"""Line-based patches that the engine attaches to findings, and the logic that applies them safely.

An edit is {"start": int, "end": int, "text": str | None} in 1-based line numbers of the ORIGINAL file:
  - replace:  start <= end, lines start..end become `text` (which may span several lines)
  - insert:   end == start - 1, `text` is inserted before line `start`
  - delete:   start <= end and text is None
A "fix" is a list of edits that must be applied together (all or nothing).
"""
import ast
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

Edit = Dict
MAX_EDITS = 400


def line_starts(content: str) -> List[int]:
    starts, pos = [0], 0
    for line in content.split("\n")[:-1]:
        pos += len(line) + 1
        starts.append(pos)
    return starts


def span_edit(content: str, starts: List[int], start: int, end: int, new_text: str, reindent: bool = False) -> Edit:
    """Replace content[start:end] with new_text, expressed as a whole-line edit.

    With reindent=True, continuation lines of new_text are prefixed with the indentation of the first line,
    so generated multi-line code can be written relative to column 0.
    """
    first = _line_index(starts, start)
    last = _line_index(starts, max(start, end - 1) if end > start else start)
    lines = content.split("\n")
    prefix = content[starts[first]:start]
    suffix = content[end:starts[last] + len(lines[last])]
    if reindent and "\n" in new_text:
        indent = lines[first][: len(lines[first]) - len(lines[first].lstrip())]
        head, *rest = new_text.split("\n")
        new_text = "\n".join([head] + [(indent + r) if r else r for r in rest])
    return {"start": first + 1, "end": last + 1, "text": prefix + new_text + suffix}


def _line_index(starts: List[int], offset: int) -> int:
    lo, hi = 0, len(starts) - 1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if starts[mid] <= offset:
            lo = mid
        else:
            hi = mid - 1
    return lo


def _valid(edit: Edit, line_count: int) -> bool:
    try:
        start, end = int(edit["start"]), int(edit["end"])
    except (KeyError, TypeError, ValueError):
        return False
    text = edit.get("text")
    if text is not None and not isinstance(text, str):
        return False
    if end == start - 1:  # insert
        return 1 <= start <= line_count + 1 and text is not None
    return 1 <= start <= end <= line_count


def _conflicts(edit: Edit, accepted: Sequence[Edit]) -> bool:
    s, e = edit["start"], edit["end"]
    for other in accepted:
        os_, oe = other["start"], other["end"]
        if e == s - 1:  # insert: conflicts only if it lands strictly inside a replaced block
            if os_ < s <= oe:
                return True
            continue
        if oe == os_ - 1:
            if s < os_ <= e:
                return True
            continue
        if s <= oe and os_ <= e:
            return True
    return False


def _apply(content: str, edits: Iterable[Edit]) -> str:
    lines = content.split("\n")
    unique, seen = [], set()
    for ed in edits:
        key = (ed["start"], ed["end"], ed.get("text"))
        if key not in seen:
            seen.add(key)
            unique.append(ed)
    # Bottom-up so earlier line numbers stay valid; at the same start, replacements before inserts.
    # Same-position inserts (e.g. several imports) end up in alphabetical order.
    for ed in sorted(unique, key=lambda x: (x["start"], x["end"], x.get("text") or ""), reverse=True):
        s, e, text = ed["start"], ed["end"], ed.get("text")
        new = [] if text is None else text.split("\n")
        lines[s - 1:e] = new
    return "\n".join(lines)


def _parses(content: str, language: str) -> bool:
    if language != "python":
        return True
    try:
        ast.parse(content)
        return True
    except (SyntaxError, ValueError):
        return False


def apply_fixes(content: str, fixes: Sequence[Tuple[object, List[Edit]]], language: str = "text") -> Tuple[str, List[object], List[object]]:
    """Apply fixes [(fix_id, edits)] to content. Returns (new_content, applied_ids, skipped_ids).

    A fix is skipped when an edit is malformed, overlaps an already accepted fix, or (for Python)
    when it would leave the file unparseable.
    """
    line_count = len(content.split("\n"))
    accepted: List[Edit] = []
    applied, skipped = [], []
    for fix_id, edits in fixes:
        edits = list(edits or [])
        if not edits or len(accepted) + len(edits) > MAX_EDITS or not all(_valid(e, line_count) for e in edits):
            skipped.append(fix_id)
            continue
        norm = [{"start": int(e["start"]), "end": int(e["end"]), "text": e.get("text")} for e in edits]
        duplicates = {(a["start"], a["end"], a["text"]) for a in accepted}
        fresh = [e for e in norm if (e["start"], e["end"], e["text"]) not in duplicates]
        if any(_conflicts(e, accepted) for e in fresh):
            skipped.append(fix_id)
            continue
        candidate = accepted + fresh
        if not _parses(_apply(content, candidate), language):
            skipped.append(fix_id)
            continue
        accepted = candidate
        applied.append(fix_id)
    return _apply(content, accepted), applied, skipped


def validate_patch(content: str, patch: Optional[List[Edit]], language: str) -> Optional[List[Edit]]:
    """Return the patch if it applies cleanly on its own, otherwise None."""
    if not patch:
        return None
    _, applied, _ = apply_fixes(content, [(0, patch)], language)
    return patch if applied else None
