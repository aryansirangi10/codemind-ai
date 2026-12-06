"""Runs reviews end-to-end and serializes them for the API."""
import logging
from collections import Counter
from typing import Dict, List, Optional

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.analysis import analyze_files
from app.analysis.base import Finding
from app.analysis.languages import default_filename, detect_language
from app.config import settings
from app.models import Project, Review, ReviewFile, ReviewFinding, User
from app.schemas import ReviewCreate
from app.services import llm

log = logging.getLogger("codemind.reviews")

DEFAULT_PROJECT = "Scratchpad"
PROJECT_COLORS = ["#7C5CFF", "#FF5A4F", "#22C55E", "#F59E0B", "#06B6D4", "#EC4899"]


def default_project(db: Session, user: User) -> Project:
    project = db.query(Project).filter(Project.owner_id == user.id, Project.name == DEFAULT_PROJECT).first()
    if project:
        return project
    project = Project(name=DEFAULT_PROJECT, description="Quick reviews from the studio.", owner_id=user.id, color=PROJECT_COLORS[0])
    db.add(project)
    db.flush()
    return project


def _validate_limits(payload: ReviewCreate):
    if len(payload.files) > settings.MAX_FILES_PER_REVIEW:
        raise HTTPException(413, f"A review can include at most {settings.MAX_FILES_PER_REVIEW} files.")
    total = 0
    for f in payload.files:
        size = len(f.content.encode("utf-8"))
        if size > settings.MAX_FILE_BYTES:
            raise HTTPException(413, f"{f.path} is larger than {settings.MAX_FILE_BYTES // 1000} KB.")
        total += size
    if total > settings.MAX_TOTAL_BYTES:
        raise HTTPException(413, f"The review is larger than {settings.MAX_TOTAL_BYTES // 1000} KB in total.")
    paths = [f.path for f in payload.files]
    if len(set(paths)) != len(paths):
        raise HTTPException(422, "File paths in a review must be unique.")


def normalize_files(payload: ReviewCreate) -> List[tuple]:
    files = []
    for f in payload.files:
        path = f.path
        if path in ("", "main.txt") or "." not in path.split("/")[-1]:
            lang = payload.language or detect_language(path, f.content)
            path = default_filename(lang) if path in ("", "main.txt") else f"{path}{default_filename(lang)[4:]}"
        files.append((path, f.content))
    return files


def run_review(db: Session, user: User, payload: ReviewCreate) -> Review:
    _validate_limits(payload)
    if payload.project_id:
        project = db.query(Project).filter(Project.id == payload.project_id, Project.owner_id == user.id).first()
        if project is None:
            raise HTTPException(404, "Project not found")
    else:
        project = default_project(db, user)

    files = normalize_files(payload)
    result = analyze_files(files, language_hint=payload.language)
    engine, ai_summary, ai_error = "static", None, None

    if payload.use_ai and llm.active_provider():
        try:
            ai_findings, ai_summary, label = llm.review(result.files, result.findings)
            result.rescore(result.findings + _drop_overlaps(ai_findings, result.findings))
            engine = f"static+{label}"
        except llm.AIError as exc:
            ai_error = str(exc)
            log.warning("AI review skipped: %s", exc)
        except Exception:  # never let the optional layer break a review
            log.exception("AI review crashed")
            ai_error = "AI review failed unexpectedly; static results shown."

    scores = result.scores
    cats = scores["categories"]
    title = payload.title or (files[0][0] if len(files) == 1 else f"{files[0][0]} + {len(files) - 1} more")
    review = Review(
        project_id=project.id, title=title[:255], language=result.primary_language, status="completed",
        engine=engine[:120], overall_score=scores["overall"], grade=scores["grade"],
        security_score=cats["security"], reliability_score=cats["reliability"],
        performance_score=cats["performance"], maintainability_score=cats["maintainability"],
        documentation_score=cats["documentation"], summary=result.summary(), ai_summary=ai_summary,
        ai_error=ai_error, stats=result.stats(), score_notes=scores["notes"], duration_ms=result.duration_ms,
    )
    db.add(review)
    db.flush()
    metrics_by_path = {m.path: m.to_dict() for m in result.metrics}
    for src in result.files:
        db.add(ReviewFile(review_id=review.id, path=src.path, language=src.language,
                          content=src.content, metrics=metrics_by_path.get(src.path)))
    for f in result.findings:
        db.add(ReviewFinding(review_id=review.id, **_finding_columns(f)))
    db.commit()
    db.refresh(review)
    return review


def _drop_overlaps(ai: List[Finding], static: List[Finding]) -> List[Finding]:
    taken = {(f.file_path, f.line, f.category) for f in static}
    return [f for f in ai if (f.file_path, f.line, f.category) not in taken]


def _finding_columns(f: Finding) -> Dict:
    d = f.to_dict()
    return {k: d[k] for k in ("rule_id", "title", "message", "category", "severity", "file_path", "line", "end_line",
                              "snippet", "suggestion", "fix_code", "cwe", "owasp", "confidence", "source", "patch")}


# ------------------------------------------------------------ serializers
def scores_of(review: Review) -> Dict:
    return {
        "overall": review.overall_score, "grade": review.grade,
        "security": review.security_score, "reliability": review.reliability_score,
        "performance": review.performance_score, "maintainability": review.maintainability_score,
        "documentation": review.documentation_score,
    }


def review_summary(review: Review) -> Dict:
    counts = Counter(f.severity for f in review.findings if f.status != "ignored")
    return {
        "id": review.id, "project_id": review.project_id,
        "project_name": review.project.name if review.project else None,
        "title": review.title, "language": review.language, "engine": review.engine, "status": review.status,
        "scores": scores_of(review),
        "finding_counts": {s: counts.get(s, 0) for s in ("critical", "high", "medium", "low", "info")},
        "open_findings": sum(1 for f in review.findings if f.status == "open"),
        "created_at": review.created_at, "duration_ms": review.duration_ms,
    }


def review_detail(review: Review) -> Dict:
    data = review_summary(review)
    data.update({
        "summary": review.summary, "ai_summary": review.ai_summary, "ai_error": review.ai_error,
        "score_notes": review.score_notes or [], "stats": review.stats or {},
        "files": review.files, "findings": review.findings,
    })
    return data


def project_out(project: Project) -> Dict:
    reviews = project.reviews  # newest first
    last = reviews[0] if reviews else None
    return {
        "id": project.id, "name": project.name, "description": project.description,
        "repo_url": project.repo_url, "color": project.color, "created_at": project.created_at,
        "review_count": len(reviews),
        "last_score": last.overall_score if last else None,
        "last_grade": last.grade if last else None,
        "avg_score": round(sum(r.overall_score for r in reviews) / len(reviews)) if reviews else None,
        "open_findings": sum(1 for f in last.findings if f.status == "open") if last else 0,
        "last_review_at": last.created_at if last else None,
    }


def pick_color(db: Session, user: User) -> str:
    count = db.query(Project).filter(Project.owner_id == user.id).count()
    return PROJECT_COLORS[count % len(PROJECT_COLORS)]


def get_owned_review(db: Session, user: User, review_id: int) -> Optional[Review]:
    return (db.query(Review).join(Project).filter(Review.id == review_id, Project.owner_id == user.id).first())
