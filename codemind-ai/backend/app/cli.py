"""CodeMind command-line scanner. Standard library only, so it runs anywhere Python 3.9+ does.

    codemind scan src/                     # human-readable report, exit 1 on high+ findings
    codemind scan . --fail-on critical     # only fail CI on criticals
    codemind scan app.py --fix             # apply every safe auto-fix in place
    codemind scan . --format sarif -o codemind.sarif   # for GitHub code scanning
    codemind rules                         # list the rule catalog
"""
import argparse
import json
import os
import sys
from typing import List, Tuple

from app import __version__
from app.analysis import analyze_files
from app.analysis.base import SEVERITIES, SEVERITY_RANK
from app.analysis.engine import fix_all
from app.analysis.languages import EXTENSIONS
from app.analysis.rules import catalog

SKIP_DIRS = {"node_modules", "vendor", "dist", "build", "out", ".git", "__pycache__", ".venv", "venv", "env",
             "site-packages", "third_party", "coverage", ".next", ".nuxt", "target", "bin", "obj", ".tox",
             ".mypy_cache", ".pytest_cache", "bower_components"}
SKIP_SUFFIXES = (".min.js", ".bundle.js", ".d.ts")
MAX_FILE_BYTES = 1_000_000

COLORS = {"critical": "\033[1;31m", "high": "\033[31m", "medium": "\033[33m", "low": "\033[36m", "info": "\033[2m",
          "bold": "\033[1m", "dim": "\033[2m", "green": "\033[32m", "reset": "\033[0m"}


def collect(paths: List[str]) -> Tuple[List[Tuple[str, str]], int]:
    files, skipped = [], 0
    for root in paths:
        if os.path.isfile(root):
            candidates = [root]
        elif os.path.isdir(root):
            candidates = []
            for dirpath, dirnames, filenames in os.walk(root):
                dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS and not d.startswith("."))
                candidates += [os.path.join(dirpath, f) for f in sorted(filenames)]
        else:
            raise SystemExit(f"codemind: no such file or directory: {root}")
        for path in candidates:
            ext = os.path.splitext(path)[1].lower()
            if (ext not in EXTENSIONS or ext in (".html", ".htm") or path.endswith(SKIP_SUFFIXES)) and not os.path.isfile(root):
                continue
            try:
                if os.path.getsize(path) > MAX_FILE_BYTES:
                    skipped += 1
                    continue
                with open(path, encoding="utf-8") as fh:
                    files.append((os.path.relpath(path), fh.read()))
            except (UnicodeDecodeError, OSError):
                skipped += 1
    return files, skipped


def paint(text: str, color: str, enabled: bool) -> str:
    return f"{COLORS[color]}{text}{COLORS['reset']}" if enabled else text


def render_text(result, color: bool, skipped: int) -> str:
    out, by_file = [], {}
    for f in result.findings:
        by_file.setdefault(f.file_path, []).append(f)
    for path in sorted(by_file):
        out.append(paint(path, "bold", color))
        for f in sorted(by_file[path], key=lambda x: (x.line, SEVERITY_RANK[x.severity])):
            fix = paint("  [auto-fix]", "green", color) if f.patch else ""
            out.append(f"  {str(f.line).rjust(4)}  {paint(f.severity.ljust(8), f.severity, color)}  "
                       f"{paint(f.rule_id.ljust(7), 'dim', color)} {f.title}: {f.message}{fix}")
        out.append("")
    stats = result.stats()
    s = result.scores
    counts = ", ".join(f"{n} {sev}" for sev, n in stats["by_severity"].items() if n) or "no issues"
    out.append(paint(f"Health {s['overall']}/100 (grade {s['grade']})", "bold", color)
               + f"  ·  {stats['files']} files, {stats['code_lines']} lines  ·  {counts}")
    if stats["fixable"]:
        out.append(paint(f"{stats['fixable']} issue(s) can be fixed automatically: re-run with --fix", "green", color))
    if stats["suppressed"]:
        out.append(paint(f"{stats['suppressed']} finding(s) suppressed by codemind: ignore comments", "dim", color))
    if skipped:
        out.append(paint(f"{skipped} file(s) skipped (binary, unreadable or over 1 MB)", "dim", color))
    return "\n".join(out)


def cmd_scan(args) -> int:
    files, skipped = collect(args.paths)
    if not files:
        print("codemind: no supported source files found", file=sys.stderr)
        return 2
    color = sys.stdout.isatty() and not args.no_color and not args.output and args.format == "text"

    if args.fix:
        total = 0
        for i, (path, content) in enumerate(files):
            new, applied, _, _ = fix_all(path, content)
            if applied and new != content:
                with open(path, "w", encoding="utf-8") as fh:
                    fh.write(new)
                files[i] = (path, new)
                total += len(applied)
                print(paint(f"fixed {len(applied)} issue(s) in {path}", "green", color), file=sys.stderr)
        print(paint(f"Applied {total} automatic fix(es).", "bold", color), file=sys.stderr)

    result = analyze_files(files)
    threshold = None if args.fail_on == "never" else SEVERITY_RANK[args.fail_on]
    findings = [f for f in result.findings if SEVERITY_RANK[f.severity] <= SEVERITY_RANK[args.min_severity]]
    result.findings = findings

    if args.format == "json":
        report = json.dumps({"version": __version__, "scores": result.scores, "summary": result.summary(),
                             "stats": result.stats(), "findings": [f.to_dict() for f in findings]}, indent=2)
    elif args.format == "sarif":
        from app.services.sarif import to_sarif
        report = json.dumps(to_sarif(f.to_dict() for f in findings), indent=2)
    else:
        report = render_text(result, color, skipped)

    if args.output:
        with open(args.output, "w", encoding="utf-8") as fh:
            fh.write(report + "\n")
        print(f"codemind: wrote {args.format} report to {args.output}", file=sys.stderr)
    else:
        print(report)

    failing = [f for f in findings if threshold is not None and SEVERITY_RANK[f.severity] <= threshold]
    return 1 if failing else 0


def cmd_rules(args) -> int:
    for r in catalog():
        print(f"{r['id']:<7} {r['severity']:<9} {r['category']:<16} {r['title']}" + (f"  ({r['cwe']})" if r["cwe"] else ""))
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="codemind", description="CodeMind AI code scanner")
    parser.add_argument("--version", action="version", version=f"codemind {__version__}")
    sub = parser.add_subparsers(dest="command", required=True)

    scan = sub.add_parser("scan", help="scan files or directories")
    scan.add_argument("paths", nargs="+", help="files or directories to scan")
    scan.add_argument("--format", choices=("text", "json", "sarif"), default="text")
    scan.add_argument("-o", "--output", help="write the report to a file")
    scan.add_argument("--fail-on", choices=SEVERITIES + ("never",), default="high",
                      help="exit with status 1 when a finding at or above this severity exists (default: high)")
    scan.add_argument("--min-severity", choices=SEVERITIES, default="info", help="hide findings below this severity")
    scan.add_argument("--fix", action="store_true", help="apply all safe automatic fixes in place before reporting")
    scan.add_argument("--no-color", action="store_true")
    scan.set_defaults(func=cmd_scan)

    rules = sub.add_parser("rules", help="list the rule catalog")
    rules.set_defaults(func=cmd_rules)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
