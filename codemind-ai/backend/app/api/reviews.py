import re
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse
from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

from app.db import get_db
from app.deps import get_current_user
from app.models import Project, Review, ReviewFinding, User
from app.schemas import FindingOut, FindingUpdate, ReviewCreate, ReviewOut, ReviewSummaryOut
from app.services import reports
from app.services.sarif import to_sarif
from app.services.review_service import get_owned_review, review_detail, review_summary, run_review

router = APIRouter()


def _owned_or_404(db: Session, user: User, review_id: int) -> Review:
    review = get_owned_review(db, user, review_id)
    if review is None:
        raise HTTPException(404, "Review not found")
    return review


@router.post("", response_model=ReviewOut, status_code=201)
async def create_review(payload: ReviewCreate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    # Analysis (and the optional AI call) is blocking work; keep it off the event loop.
    review = await run_in_threadpool(run_review, db, user, payload)
    return review_detail(review)


@router.get("", response_model=List[ReviewSummaryOut])
def list_reviews(
    project_id: Optional[int] = None,
    q: Optional[str] = Query(default=None, max_length=120),
    grade: Optional[str] = Query(default=None, pattern=r"^[ABCDF]$"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    query = (db.query(Review).join(Project).filter(Project.owner_id == user.id)
             .options(selectinload(Review.findings), selectinload(Review.project)))
    if project_id:
        query = query.filter(Review.project_id == project_id)
    if grade:
        query = query.filter(Review.grade == grade)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(or_(Review.title.ilike(like), Review.language.ilike(like), Project.name.ilike(like)))
    reviews = query.order_by(Review.created_at.desc(), Review.id.desc()).offset(offset).limit(limit).all()
    return [review_summary(r) for r in reviews]


@router.get("/{review_id}", response_model=ReviewOut)
def get_review(review_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return review_detail(_owned_or_404(db, user, review_id))


@router.delete("/{review_id}", status_code=204)
def delete_review(review_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.delete(_owned_or_404(db, user, review_id))
    db.commit()
    return Response(status_code=204)


@router.patch("/{review_id}/findings/{finding_id}", response_model=FindingOut)
def update_finding(review_id: int, finding_id: int, payload: FindingUpdate,
                   db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _owned_or_404(db, user, review_id)
    finding = db.query(ReviewFinding).filter(ReviewFinding.id == finding_id, ReviewFinding.review_id == review_id).first()
    if finding is None:
        raise HTTPException(404, "Finding not found")
    finding.status = payload.status
    db.commit()
    db.refresh(finding)
    return finding


def _filename(review: Review, ext: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", review.title).strip("-").lower()[:60] or "review"
    return f"codemind-review-{review.id}-{slug}.{ext}"


@router.get("/{review_id}/report.md", response_class=PlainTextResponse)
def report_markdown(review_id: int, download: bool = False, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    review = _owned_or_404(db, user, review_id)
    headers = {"Content-Disposition": f'attachment; filename="{_filename(review, "md")}"'} if download else None
    return PlainTextResponse(reports.markdown_report(review), media_type="text/markdown; charset=utf-8", headers=headers)


@router.get("/{review_id}/report.sarif")
def report_sarif(review_id: int, download: bool = False, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    review = _owned_or_404(db, user, review_id)
    findings = [{c: getattr(f, c) for c in ("rule_id", "title", "message", "category", "severity", "file_path", "line",
                                             "end_line", "suggestion", "source")} for f in review.findings if f.status == "open"]
    headers = {"Content-Disposition": f'attachment; filename="{_filename(review, "sarif")}"'} if download else None
    return JSONResponse(to_sarif(findings), media_type="application/sarif+json", headers=headers)


@router.get("/{review_id}/report.html", response_class=HTMLResponse)
def report_html(review_id: int, download: bool = False, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    review = _owned_or_404(db, user, review_id)
    headers = {"Content-Disposition": f'attachment; filename="{_filename(review, "html")}"'} if download else None
    return HTMLResponse(reports.html_report(review), headers=headers)
