"""Deterministic, explainable health scoring."""
import math
from typing import Dict, List

from app.analysis.base import CATEGORIES, FileMetrics, Finding

SEVERITY_WEIGHT = {"critical": 25.0, "high": 12.0, "medium": 5.0, "low": 2.0, "info": 0.5}
CATEGORY_WEIGHT = {"security": 0.35, "reliability": 0.25, "performance": 0.15, "maintainability": 0.15, "documentation": 0.10}
CRITICAL_CAP = 45
HIGH_CAP = 74
DECAY = 45.0


def grade_for(score: int) -> str:
    if score >= 90:
        return "A"
    if score >= 80:
        return "B"
    if score >= 70:
        return "C"
    if score >= 55:
        return "D"
    return "F"


def _documentation_score(metrics: List[FileMetrics]) -> int:
    code = sum(m.code_lines for m in metrics)
    comments = sum(m.comment_lines for m in metrics)
    public = sum(m.public_defs for m in metrics)
    documented = sum(m.documented_defs for m in metrics)
    comment_ratio = comments / max(1, code)
    comment_part = min(1.0, comment_ratio / 0.15)
    if public:
        coverage = documented / public
        value = 0.7 * coverage + 0.3 * comment_part
    else:
        value = max(comment_part, 0.8 if code < 40 else 0.5)
    return int(round(20 + 80 * max(0.0, min(1.0, value))))


def compute_scores(findings: List[Finding], metrics: List[FileMetrics]) -> Dict:
    code_lines = sum(m.code_lines for m in metrics)
    size_factor = max(1.0, (code_lines / 400.0) ** 0.5)

    penalties = {c: 0.0 for c in CATEGORIES}
    for f in findings:
        penalties[f.category] = penalties.get(f.category, 0.0) + SEVERITY_WEIGHT.get(f.severity, 1.0)

    scores = {}
    for cat in CATEGORIES:
        if cat == "documentation":
            continue
        scores[cat] = int(round(100 * math.exp(-(penalties[cat] / size_factor) / DECAY)))
    scores["documentation"] = _documentation_score(metrics)

    weighted = sum(scores[c] * w for c, w in CATEGORY_WEIGHT.items())
    overall = int(round(weighted))
    notes = []
    criticals = [f for f in findings if f.severity == "critical"]
    highs = [f for f in findings if f.severity == "high"]
    if criticals and overall > CRITICAL_CAP:
        overall = CRITICAL_CAP
        notes.append(f"Capped at {CRITICAL_CAP}: {len(criticals)} critical issue{'s' if len(criticals) != 1 else ''} must be fixed before this code is shippable.")
    elif highs and overall > HIGH_CAP:
        overall = HIGH_CAP
        notes.append(f"Capped at {HIGH_CAP}: resolve {len(highs)} high-severity issue{'s' if len(highs) != 1 else ''} to reach a B or better.")
    for cat in CATEGORIES:
        if scores[cat] < 60:
            notes.append(f"{cat.capitalize()} is the weakest area ({scores[cat]}/100).")

    return {
        "overall": overall,
        "grade": grade_for(overall),
        "categories": scores,
        "weights": CATEGORY_WEIGHT,
        "notes": notes,
    }
