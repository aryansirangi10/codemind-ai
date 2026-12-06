from collections import Counter
from typing import Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, selectinload

from app.analysis.rules import RULES
from app.db import get_db
from app.deps import get_current_user
from app.models import Project, Review, User
from app.schemas import ReviewSummaryOut, iso_utc
from app.services.review_service import review_summary

router = APIRouter()


@router.get("/overview")
def overview(project_id: Optional[int] = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    query = (db.query(Review).join(Project).filter(Project.owner_id == user.id)
             .options(selectinload(Review.findings), selectinload(Review.project)))
    if project_id:
        query = query.filter(Review.project_id == project_id)
    reviews = query.order_by(Review.created_at.asc(), Review.id.asc()).all()
    project_count = db.query(Project).filter(Project.owner_id == user.id).count()

    severity, category, rules, languages = Counter(), Counter(), Counter(), Counter()
    open_total = resolved_total = fixable_open = 0
    for r in reviews:
        languages[r.language] += 1
        for f in r.findings:
            if f.status == "ignored":
                continue
            if f.status == "resolved":
                resolved_total += 1
                continue
            open_total += 1
            fixable_open += 1 if f.patch else 0
            severity[f.severity] += 1
            category[f.category] += 1
            rules[f.rule_id] += 1

    scores = [r.overall_score for r in reviews]
    recent = scores[-5:]
    previous = scores[-10:-5]
    delta = round(sum(recent) / len(recent) - sum(previous) / len(previous)) if len(recent) == 5 and len(previous) >= 3 else None
    cat_avgs = {}
    if reviews:
        for cat in ("security", "reliability", "performance", "maintainability", "documentation"):
            cat_avgs[cat] = round(sum(getattr(r, f"{cat}_score") for r in reviews) / len(reviews))

    top_rules = []
    for rule_id, count in rules.most_common(6):
        rule = RULES.get(rule_id)
        top_rules.append({"rule_id": rule_id, "count": count, "title": rule.title if rule else "AI finding",
                          "severity": rule.severity if rule else "medium", "category": rule.category if rule else "maintainability"})

    return {
        "totals": {
            "reviews": len(reviews),
            "projects": project_count,
            "open_findings": open_total,
            "resolved_findings": resolved_total,
            "fixable_open": fixable_open,
            "critical_open": severity.get("critical", 0),
            "lines_analyzed": sum((r.stats or {}).get("code_lines", 0) for r in reviews),
            "avg_score": round(sum(scores) / len(scores)) if scores else None,
            "score_delta": delta,
        },
        "trend": [{"id": r.id, "title": r.title, "score": r.overall_score, "grade": r.grade,
                   "created_at": iso_utc(r.created_at)} for r in reviews[-24:]],
        "by_severity": {s: severity.get(s, 0) for s in ("critical", "high", "medium", "low", "info")},
        "by_category": {c: category.get(c, 0) for c in ("security", "reliability", "performance", "maintainability", "documentation")},
        "category_scores": cat_avgs,
        "grades": dict(Counter(r.grade for r in reviews)),
        "languages": dict(languages),
        "top_rules": top_rules,
        "recent": [ReviewSummaryOut(**review_summary(r)).model_dump(mode="json") for r in reversed(reviews[-6:])],
    }
