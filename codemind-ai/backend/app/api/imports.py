from fastapi import APIRouter, Depends, HTTPException
from fastapi.concurrency import run_in_threadpool

from app.deps import get_current_user
from app.models import User
from app.schemas import GitHubImport
from app.security import RateLimiter
from app.services import github

router = APIRouter()
import_limiter = RateLimiter(limit=10, window_seconds=60)


@router.post("/github")
async def import_github(payload: GitHubImport, user: User = Depends(get_current_user)):
    """Fetch reviewable source files from a public GitHub repository (nothing is stored until you run a review)."""
    if not import_limiter.allow(f"user:{user.id}"):
        raise HTTPException(429, "Too many imports. Try again in a minute.")
    try:
        return await run_in_threadpool(github.import_repo, payload.url, payload.path)
    except github.GitHubError as exc:
        raise HTTPException(exc.status, str(exc))
