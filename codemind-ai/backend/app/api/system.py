"""Unauthenticated endpoints: health, rule catalog, and the instant analyzer used by the landing page."""
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.analysis import analyze_files, catalog
from app.analysis.languages import LANGUAGE_LABELS, default_filename, detect_language
from app.config import APP_VERSION, settings
from app.db import get_db
from app.deps import client_ip
from app.analysis.engine import fix_all
from app.analysis.fixes import apply_fixes
from app.schemas import AnalyzeOut, AnalyzeRequest, FixOut, FixRequest
from app.security import analyze_limiter
from app.services import llm

router = APIRouter()


@router.get("/health")
def health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        database = "ok"
    except Exception as exc:  # pragma: no cover - reported, not raised
        database = f"error: {exc.__class__.__name__}"
    return {"status": "ok" if database == "ok" else "degraded", "version": APP_VERSION,
            "environment": settings.ENVIRONMENT, "database": database, "ai": llm.status()}


@router.get("/rules")
def rules():
    return {"rules": catalog(), "languages": LANGUAGE_LABELS}


@router.post("/analyze", response_model=AnalyzeOut)
def analyze(payload: AnalyzeRequest, request: Request):
    """Stateless static analysis (no account needed). Nothing is stored."""
    if not analyze_limiter.allow(client_ip(request)):
        raise HTTPException(429, "Too many requests. Slow down a little.")
    if not payload.code.strip():
        raise HTTPException(422, "Code is empty.")
    lang = payload.language or detect_language(payload.file_name or "", payload.code)
    path = payload.file_name or default_filename(lang)
    result = analyze_files([(path, payload.code)], language_hint=lang)
    s = result.scores
    return {
        "language": result.primary_language,
        "scores": {"overall": s["overall"], "grade": s["grade"], **s["categories"]},
        "summary": result.summary(), "score_notes": s["notes"], "stats": result.stats(),
        "findings": [f.to_dict() for f in result.findings], "duration_ms": result.duration_ms,
    }


@router.post("/fix", response_model=FixOut)
def fix(payload: FixRequest, request: Request):
    """Apply fixes to code (stateless). With `fixes` omitted, every safe fix is applied in up to 4 passes."""
    if not analyze_limiter.allow(client_ip(request)):
        raise HTTPException(429, "Too many requests. Slow down a little.")
    lang = payload.language or detect_language(payload.file_name or "", payload.code)
    path = payload.file_name or default_filename(lang)
    if payload.fixes is None:
        new, applied, before, after = fix_all(path, payload.code, language=lang, rules=set(payload.rules) if payload.rules else None)
        return {"code": new, "applied": [f"{rid}:{line}" for rid, line in applied], "skipped": [], "changed": new != payload.code,
                "score_before": before.scores["overall"], "score_after": after.scores["overall"],
                "grade_before": before.scores["grade"], "grade_after": after.scores["grade"]}
    fixes = [(item.id, [e.model_dump() for e in item.edits]) for item in payload.fixes]
    new, applied, skipped = apply_fixes(payload.code, fixes, lang)
    return {"code": new, "applied": applied, "skipped": skipped, "changed": new != payload.code}
