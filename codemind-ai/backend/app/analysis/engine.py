"""Analysis entry point: files in, findings + metrics + scores out."""
import re
import time
from collections import Counter
from typing import Dict, Iterable, List, Optional, Tuple

from app.analysis.base import SEVERITY_RANK, FileMetrics, Finding, SourceFile
from app.analysis.fixes import validate_patch
from app.analysis.languages import LANGUAGE_LABELS, detect_language
from app.analysis.pattern_rules import analyze_patterns
from app.analysis.python_rules import analyze_python
from app.analysis.scoring import compute_scores


# `# codemind: ignore` or `// codemind: ignore[SEC005, REL009]` on the flagged line (or the line above)
SUPPRESS_RE = re.compile(r"codemind\s*:\s*ignore(?:\[([A-Z0-9_,\s-]+)\])?", re.IGNORECASE)
SUPPRESS_FILE_RE = re.compile(r"codemind\s*:\s*ignore-file", re.IGNORECASE)


def _suppressed(src: SourceFile, finding: Finding) -> bool:
    for line_no in (finding.line, finding.line - 1):
        text = src.line_text(line_no)
        if line_no == finding.line - 1 and text.strip() and not text.strip().startswith(("#", "//", "/*", "*", "--")):
            continue  # the line above only counts when it is a standalone comment
        m = SUPPRESS_RE.search(text)
        if m and (not m.group(1) or finding.rule_id.upper() in {r.strip().upper() for r in m.group(1).split(",")}):
            return True
    return False


class AnalysisResult:
    def __init__(self, files: List[SourceFile], findings: List[Finding], metrics: List[FileMetrics], duration_ms: int,
                 suppressed: int = 0):
        self.files = files
        self.findings = findings
        self.metrics = metrics
        self.duration_ms = duration_ms
        self.suppressed = suppressed
        self.scores = compute_scores(findings, metrics)

    def rescore(self, findings: List[Finding]):
        self.findings = sort_findings(dedupe(findings))
        self.scores = compute_scores(self.findings, self.metrics)

    @property
    def primary_language(self) -> str:
        counts = Counter()
        for m in self.metrics:
            counts[m.language] += max(1, m.code_lines)
        return counts.most_common(1)[0][0] if counts else "text"

    def stats(self) -> Dict:
        sev = Counter(f.severity for f in self.findings)
        cat = Counter(f.category for f in self.findings)
        complexities = [m.max_complexity for m in self.metrics if m.max_complexity]
        return {
            "files": len(self.files),
            "total_lines": sum(m.total_lines for m in self.metrics),
            "code_lines": sum(m.code_lines for m in self.metrics),
            "comment_lines": sum(m.comment_lines for m in self.metrics),
            "functions": sum(m.functions for m in self.metrics),
            "classes": sum(m.classes for m in self.metrics),
            "max_complexity": max(complexities) if complexities else 0,
            "max_nesting": max((m.max_nesting for m in self.metrics), default=0),
            "doc_coverage": _ratio(sum(m.documented_defs for m in self.metrics), sum(m.public_defs for m in self.metrics)),
            "by_severity": {s: sev.get(s, 0) for s in ("critical", "high", "medium", "low", "info")},
            "fixable": sum(1 for f in self.findings if f.patch),
            "suppressed": self.suppressed,
            "by_category": dict(cat),
            "languages": sorted({m.language for m in self.metrics}),
        }

    def summary(self) -> str:
        return build_summary(self)


def _ratio(a: int, b: int) -> Optional[float]:
    return round(a / b, 2) if b else None


def dedupe(findings: Iterable[Finding]) -> List[Finding]:
    seen, out = set(), []
    for f in findings:
        key = (f.file_path, f.line, f.rule_id if f.source == "static" else f.category)
        if key in seen:
            continue
        seen.add(key)
        out.append(f)
    return out


def sort_findings(findings: List[Finding]) -> List[Finding]:
    return sorted(findings, key=lambda f: (SEVERITY_RANK.get(f.severity, 9), f.file_path, f.line))


def analyze_files(files: List[Tuple[str, str]], language_hint: Optional[str] = None) -> AnalysisResult:
    """Analyze (path, content) pairs."""
    started = time.perf_counter()
    sources, metrics, findings = [], [], []
    suppressed = 0
    for path, content in files:
        lang = language_hint if (language_hint and len(files) == 1) else detect_language(path, content)
        src = SourceFile(path=path, content=content, language=lang)
        m = FileMetrics(path=path, language=lang, total_lines=len(src.lines) if src.content else 0)
        file_findings = analyze_patterns(src, m)
        if lang == "python":
            file_findings += analyze_python(src, m)
        if SUPPRESS_FILE_RE.search("\n".join(src.lines[:5])):
            suppressed += len(file_findings)
            file_findings = []
        kept = []
        for f in file_findings:
            if _suppressed(src, f):
                suppressed += 1
                continue
            f.patch = validate_patch(src.content, f.patch, lang)
            kept.append(f)
        sources.append(src)
        metrics.append(m)
        findings.extend(kept)
    duration = int((time.perf_counter() - started) * 1000)
    return AnalysisResult(sources, sort_findings(dedupe(findings)), metrics, duration, suppressed)


def fix_all(path: str, content: str, language: Optional[str] = None, rules: Optional[set] = None, max_passes: int = 4):
    """Apply every safe patch, re-analyzing between passes so overlapping fixes land too.

    Returns (new_content, applied: list of (rule_id, line) from the original pass numbering, before, after).
    """
    from app.analysis.fixes import apply_fixes

    before = analyze_files([(path, content)], language_hint=language)
    current, applied, result = content, [], before
    for _ in range(max_passes):
        fixes = [((f.rule_id, f.line), f.patch) for f in result.findings
                 if f.patch and (rules is None or f.rule_id in rules)]
        if not fixes:
            break
        current, done, _ = apply_fixes(current, fixes, result.files[0].language)
        if not done:
            break
        applied.extend(done)
        result = analyze_files([(path, current)], language_hint=language)
    return current, applied, before, result


def build_summary(result: AnalysisResult) -> str:
    stats = result.stats()
    langs = ", ".join(LANGUAGE_LABELS.get(l, l) for l in stats["languages"]) or "text"
    files = stats["files"]
    head = f"Scanned {files} {langs} file{'s' if files != 1 else ''} ({stats['code_lines']} lines of code)."
    sev = stats["by_severity"]
    blocking = [f for f in result.findings if f.severity in ("critical", "high")]
    if result.suppressed:
        head += f" {result.suppressed} finding{'s' if result.suppressed != 1 else ''} suppressed by codemind: ignore comments."
    if not result.findings:
        return head + " No issues found. The code follows every rule in the catalog."
    counts = ", ".join(f"{n} {s}" for s, n in sev.items() if n)
    body = f" Found {len(result.findings)} issue{'s' if len(result.findings) != 1 else ''} ({counts})."
    if blocking:
        top = blocking[:3]
        listed = "; ".join(f"{f.title} at {f.file_path}:{f.line}" for f in top)
        more = f" and {len(blocking) - 3} more" if len(blocking) > 3 else ""
        body += f" Fix first: {listed}{more}."
    else:
        body += " Nothing blocking. The remaining items are quality improvements."
    return head + body
