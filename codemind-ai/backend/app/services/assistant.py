"""Review assistant: answers questions about reviews using the LLM when configured,
otherwise with a deterministic engine grounded in the user's actual review data."""
import logging
import re
from typing import List, Optional, Tuple

from sqlalchemy.orm import Session

from app.analysis.rules import RULES
from app.analysis.scoring import CATEGORY_WEIGHT, CRITICAL_CAP, HIGH_CAP
from app.models import ChatMessage, Project, Review, User
from app.services import llm

log = logging.getLogger("codemind.assistant")

DEFAULT_SUGGESTIONS = [
    "Summarize my latest review",
    "What should I fix first?",
    "Explain SQL injection (SEC002)",
    "How is the health score calculated?",
    "Am I improving over time?",
]


def _latest_review(db: Session, user: User, project: Optional[Project], review_id: Optional[int]) -> Optional[Review]:
    q = db.query(Review).join(Project).filter(Project.owner_id == user.id)
    if review_id:
        return q.filter(Review.id == review_id).first()
    if project:
        q = q.filter(Review.project_id == project.id)
    return q.order_by(Review.created_at.desc(), Review.id.desc()).first()


def _find_rule(text: str):
    m = re.search(r"\b(SEC|REL|PRF|MNT|DOC)\s?-?(\d{3})\b", text, re.I)
    if m:
        return RULES.get(f"{m.group(1).upper()}{m.group(2)}")
    lowered = text.lower()
    aliases = {"sql": "SEC002", "injection": "SEC002", "xss": "SEC008", "cross-site": "SEC008", "secret": "SEC005",
               "password": "SEC005", "api key": "SEC005", "eval": "SEC001", "pickle": "SEC004", "deserial": "SEC004",
               "shell": "SEC003", "command injection": "SEC003", "md5": "SEC006", "sha1": "SEC006", "tls": "SEC007",
               "certificate": "SEC007", "n+1": "PRF001", "loop": "PRF001", "complexity": "MNT001", "docstring": "DOC001",
               "except": "REL002", "swallow": "REL003", "mutable default": "REL004", "timeout": "REL007"}
    for word, rid in aliases.items():
        if word in lowered:
            return RULES[rid]
    for rule in RULES.values():
        if rule.title.lower() in lowered:
            return rule
    return None


def _fmt_finding(f, with_fix: bool = True) -> str:
    line = f"- **{f.title}** ({f.severity}) at `{f.file_path}:{f.line}`: {f.message}"
    if with_fix and f.suggestion:
        line += f"\n  - Fix: {f.suggestion}"
    return line


def offline_answer(db: Session, user: User, message: str, project: Optional[Project], review: Optional[Review]) -> Tuple[str, List[str]]:
    text = message.lower()
    open_findings = [f for f in review.findings if f.status == "open"] if review else []
    blocking = [f for f in open_findings if f.severity in ("critical", "high")]

    if any(w in text for w in ("trend", "progress", "improv", "over time", "history")):
        q = db.query(Review).join(Project).filter(Project.owner_id == user.id)
        if project:
            q = q.filter(Review.project_id == project.id)
        recent = q.order_by(Review.created_at.desc(), Review.id.desc()).limit(10).all()
        if len(recent) < 2:
            return "You need at least two reviews to see a trend. Run another review in the Studio and ask again.", DEFAULT_SUGGESTIONS[:3]
        newest, oldest = recent[0], recent[-1]
        delta = newest.overall_score - oldest.overall_score
        direction = "up" if delta > 0 else "down" if delta < 0 else "flat"
        lines = [f"Across your last {len(recent)} reviews the health score is **{direction}** "
                 f"({oldest.overall_score} → {newest.overall_score}, {delta:+d})."]
        lines += [f"- {r.created_at:%b %d} · {r.title}: **{r.overall_score}** ({r.grade})" for r in recent[:6] if r.created_at]
        return "\n".join(lines), ["What should I fix first?", "Summarize my latest review"]

    if any(w in text for w in ("score", "calculat", "grade", "weight")) and not _find_rule(message):
        weights = ", ".join(f"{c} {int(w * 100)}%" for c, w in CATEGORY_WEIGHT.items())
        out = ("The health score is a weighted average of five category scores: " + weights + ". "
               "Each finding subtracts from its category with diminishing returns (critical 25, high 12, medium 5, low 2, info 0.5 penalty points, "
               "scaled down for larger codebases). Documentation is measured from docstring and comment coverage. "
               f"Any critical finding caps the overall score at {CRITICAL_CAP} (grade F); any high finding caps it at {HIGH_CAP}.")
        if review:
            out += f"\n\nYour latest review **{review.title}** scored **{review.overall_score}** ({review.grade})."
            for note in review.score_notes or []:
                out += f"\n- {note}"
        return out, ["What should I fix first?", "Explain the security score"]

    rule = _find_rule(message)
    if rule and any(w in text for w in ("explain", "what is", "what's", "why", "how", "tell me", rule.id.lower(), "mean")):
        hits = [f for f in open_findings if f.rule_id == rule.id]
        out = f"### {rule.title} ({rule.id})\n\n{rule.description}\n\n**How to fix:** {rule.remediation}"
        if rule.cwe or rule.owasp:
            out += f"\n\nReferences: {' · '.join(x for x in (rule.cwe, rule.owasp) if x)}"
        if hits:
            out += f"\n\nIn **{review.title}** this appears {len(hits)} time{'s' if len(hits) != 1 else ''}:\n" + "\n".join(_fmt_finding(f, False) for f in hits[:5])
            if hits[0].fix_code:
                out += f"\n\nSuggested fix for line {hits[0].line}:\n```\n{hits[0].fix_code}\n```"
        return out, ["What should I fix first?", "How is the health score calculated?"]

    if not review:
        return ("I don't have any reviews to look at yet. Open the **Studio**, paste some code (or pick a sample) and run a review. "
                "Then I can summarize it, prioritize fixes and explain each rule."), ["Explain SQL injection (SEC002)", "How is the health score calculated?"]

    if any(w in text for w in ("fix first", "priorit", "critical", "worst", "urgent", "important", "biggest", "top")):
        if not blocking:
            rest = open_findings[:5]
            if not rest:
                return f"**{review.title}** has no open findings. Nice work.", ["Am I improving over time?"]
            return ("Nothing critical or high is open. The most useful remaining improvements:\n" + "\n".join(_fmt_finding(f) for f in rest)), ["Summarize my latest review"]
        out = f"Fix these first in **{review.title}**, in order:\n" + "\n".join(_fmt_finding(f) for f in blocking[:6])
        if blocking[0].fix_code:
            out += f"\n\nStart with line {blocking[0].line}:\n```\n{blocking[0].fix_code}\n```"
        return out, [f"Explain {blocking[0].rule_id}", "How is the health score calculated?"]

    # Default: summarize
    counts = {}
    for f in open_findings:
        counts[f.severity] = counts.get(f.severity, 0) + 1
    count_txt = ", ".join(f"{n} {s}" for s, n in counts.items()) or "no open findings"
    out = (f"**{review.title}** · health **{review.overall_score}/100** (grade {review.grade}) · {count_txt}.\n\n{review.summary}")
    weakest = min(("security", "reliability", "performance", "maintainability", "documentation"),
                  key=lambda c: getattr(review, f"{c}_score"))
    out += f"\n\nWeakest area: **{weakest}** ({getattr(review, f'{weakest}_score')}/100)."
    if blocking:
        out += "\n\nBlocking issues:\n" + "\n".join(_fmt_finding(f, False) for f in blocking[:4])
    return out, ["What should I fix first?", "How is the health score calculated?", "Am I improving over time?"]


def _ai_context(review: Optional[Review]) -> str:
    if not review:
        return "The user has no reviews yet."
    parts = [f"Latest review: '{review.title}' (id {review.id}), score {review.overall_score}/100 grade {review.grade}.",
             f"Summary: {review.summary}"]
    for f in [f for f in review.findings if f.status == "open"][:25]:
        parts.append(f"- [{f.severity}] {f.rule_id} {f.title} at {f.file_path}:{f.line}: {f.message}")
    budget = 12_000
    for file in review.files:
        snippet = file.content[:budget]
        parts.append(f"\nFile {file.path}:\n```\n{snippet}\n```")
        budget -= len(snippet)
        if budget <= 0:
            break
    return "\n".join(parts)


AI_SYSTEM = ("You are CodeMind, a concise senior code reviewer embedded in a code review tool. "
             "Answer using the review context below. Reference files and line numbers. Use short Markdown with code blocks for fixes. "
             "If the context does not contain the answer, say so plainly.\n\nContext:\n")


def answer(db: Session, user: User, message: str, project: Optional[Project], review_id: Optional[int]) -> Tuple[str, str, List[str], Optional[Review]]:
    review = _latest_review(db, user, project, review_id)
    if llm.active_provider():
        history_q = db.query(ChatMessage).filter(ChatMessage.user_id == user.id)
        history_q = history_q.filter(ChatMessage.project_id == (project.id if project else None))
        history = list(reversed(history_q.order_by(ChatMessage.id.desc()).limit(8).all()))
        messages = [{"role": m.role, "content": m.content} for m in history] + [{"role": "user", "content": message}]
        try:
            reply = llm.chat(AI_SYSTEM + _ai_context(review), messages).strip()
            if reply:
                status = llm.status()
                return reply, f"{status['provider']}:{status['model']}", DEFAULT_SUGGESTIONS[:3], review
        except llm.AIError as exc:
            log.warning("Assistant AI failed, using offline engine: %s", exc)
    text, suggestions = offline_answer(db, user, message, project, review)
    return text, "offline", suggestions, review
