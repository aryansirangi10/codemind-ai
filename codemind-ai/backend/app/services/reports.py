"""Markdown and standalone HTML report rendering."""
from html import escape
from typing import Dict

from app.models import Review

SEV_COLORS = {"critical": "#e5484d", "high": "#f76b15", "medium": "#d4a72c", "low": "#3e9bd8", "info": "#8b8d98"}
CATS = ("security", "reliability", "performance", "maintainability", "documentation")


def _scores(review: Review) -> Dict[str, int]:
    return {c: getattr(review, f"{c}_score") for c in CATS}


def markdown_report(review: Review) -> str:
    out = [
        f"# Code review: {review.title}",
        "",
        f"**Project:** {review.project.name}  ",
        f"**Date:** {review.created_at:%Y-%m-%d %H:%M} UTC  " if review.created_at else "",
        f"**Engine:** {review.engine}  ",
        f"**Health score:** {review.overall_score}/100 (grade {review.grade})",
        "",
        "## Summary",
        "",
        review.summary or "",
    ]
    if review.ai_summary:
        out += ["", f"> **AI assessment:** {review.ai_summary}"]
    out += ["", "## Scores", "", "| Category | Score |", "| --- | --- |"]
    out += [f"| {c.capitalize()} | {s} |" for c, s in _scores(review).items()]
    for note in review.score_notes or []:
        out.append(f"\n_{note}_")
    findings = [f for f in review.findings if f.status != "ignored"]
    out += ["", f"## Findings ({len(findings)})", ""]
    if not findings:
        out.append("No issues found.")
    for i, f in enumerate(findings, 1):
        tags = " · ".join(x for x in (f.rule_id, f.cwe, f.owasp, f.status if f.status != "open" else None) if x)
        out += [f"### {i}. [{f.severity.upper()}] {f.title}", "", f"`{f.file_path}:{f.line}` · {f.category} · {tags}", "", f.message, ""]
        if f.snippet:
            out += ["```", f.snippet, "```", ""]
        if f.suggestion:
            out += [f"**How to fix:** {f.suggestion}", ""]
        if f.fix_code:
            out += ["```", f.fix_code, "```", ""]
    return "\n".join(line for line in out if line is not None)


def html_report(review: Review) -> str:
    scores = _scores(review)
    findings = [f for f in review.findings if f.status != "ignored"]
    score_rows = "".join(
        f'<div class="bar"><span>{c.capitalize()}</span><div class="track"><i style="width:{s}%"></i></div><b>{s}</b></div>'
        for c, s in scores.items())
    items = []
    for f in findings:
        color = SEV_COLORS.get(f.severity, "#888")
        tags = "".join(f'<span class="tag">{escape(t)}</span>' for t in (f.rule_id, f.cwe, f.owasp, f.category) if t)
        snippet = f'<pre>{escape(f.snippet)}</pre>' if f.snippet else ""
        fix = f'<p class="label">Suggested fix</p><pre class="fix">{escape(f.fix_code)}</pre>' if f.fix_code else ""
        items.append(f"""
        <article style="border-left-color:{color}">
          <header><span class="sev" style="background:{color}">{escape(f.severity)}</span>
          <h3>{escape(f.title)}</h3><code>{escape(f.file_path)}:{f.line}</code></header>
          <div class="tags">{tags}</div>
          <p>{escape(f.message)}</p>{snippet}
          {f'<p><strong>How to fix:</strong> {escape(f.suggestion)}</p>' if f.suggestion else ''}{fix}
        </article>""")
    notes = "".join(f"<li>{escape(n)}</li>" for n in (review.score_notes or []))
    ai = f'<blockquote><strong>AI assessment.</strong> {escape(review.ai_summary)}</blockquote>' if review.ai_summary else ""
    date = f"{review.created_at:%Y-%m-%d %H:%M} UTC" if review.created_at else ""
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Review: {escape(review.title)}</title>
<style>
:root{{--ink:#16171d;--muted:#5d606b;--line:#e4e5ea;--bg:#fff;--soft:#f6f6f8}}
*{{box-sizing:border-box}}body{{margin:0;font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;color:var(--ink);background:var(--bg)}}
main{{max-width:880px;margin:0 auto;padding:48px 24px}}h1{{font-size:28px;margin:0 0 4px}}.meta{{color:var(--muted);font-size:13px}}
.hero{{display:flex;gap:32px;align-items:center;margin:32px 0;padding:24px;border:1px solid var(--line);border-radius:14px}}
.score{{font-size:56px;font-weight:800;line-height:1}}.score small{{font-size:16px;color:var(--muted);font-weight:500}}
.grade{{display:inline-block;margin-top:6px;padding:2px 10px;border-radius:99px;background:var(--soft);font-weight:700}}
.bars{{flex:1;display:grid;gap:8px}}.bar{{display:grid;grid-template-columns:130px 1fr 34px;gap:10px;align-items:center;font-size:13px}}
.track{{height:8px;background:var(--soft);border-radius:9px;overflow:hidden}}.track i{{display:block;height:100%;background:linear-gradient(90deg,#7c5cff,#ff5a4f)}}
article{{border:1px solid var(--line);border-left:4px solid;border-radius:10px;padding:16px 18px;margin:14px 0;break-inside:avoid}}
article header{{display:flex;gap:10px;align-items:center;flex-wrap:wrap}}article h3{{margin:0;font-size:16px;flex:1}}
.sev{{color:#fff;font-size:11px;font-weight:700;text-transform:uppercase;padding:2px 8px;border-radius:6px}}
.tags{{margin:8px 0}}.tag{{font-size:11px;background:var(--soft);border:1px solid var(--line);padding:1px 7px;border-radius:6px;margin-right:6px}}
pre{{background:#0f1117;color:#e6e6ef;padding:12px 14px;border-radius:8px;overflow:auto;font:12.5px/1.5 "JetBrains Mono",Menlo,monospace}}
pre.fix{{border-left:3px solid #22c55e}}.label{{font-size:12px;font-weight:700;color:var(--muted);margin-bottom:4px}}
blockquote{{margin:16px 0;padding:12px 16px;background:var(--soft);border-radius:8px}}code{{font-size:12.5px;color:var(--muted)}}
@media (max-width:640px){{.hero{{flex-direction:column;align-items:flex-start}}.bar{{grid-template-columns:100px 1fr 30px}}}}
</style></head><body><main>
<h1>{escape(review.title)}</h1>
<div class="meta">{escape(review.project.name)} · {date} · engine: {escape(review.engine)} · CodeMind AI</div>
<section class="hero"><div><div class="score">{review.overall_score}<small>/100</small></div><span class="grade">Grade {review.grade}</span></div>
<div class="bars">{score_rows}</div></section>
<h2>Summary</h2><p>{escape(review.summary or '')}</p>{ai}{f'<ul>{notes}</ul>' if notes else ''}
<h2>Findings ({len(findings)})</h2>{''.join(items) or '<p>No issues found.</p>'}
</main></body></html>"""
