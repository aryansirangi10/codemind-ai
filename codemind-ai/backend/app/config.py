"""Application settings, loaded from environment variables and backend/.env."""
import logging
import secrets
from pathlib import Path
from typing import List, Optional

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent
DATA_DIR = BACKEND_DIR / "data"

log = logging.getLogger("codemind.config")

from app import __version__ as APP_VERSION  # noqa: E402


class Settings(BaseSettings):
    PROJECT_NAME: str = "CodeMind AI"
    API_V1_STR: str = "/api/v1"
    ENVIRONMENT: str = "development"

    SECRET_KEY: Optional[str] = None
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7

    DATABASE_URL: str = f"sqlite:///{DATA_DIR / 'codemind.db'}"

    # Serve the SPA from FastAPI so the whole app runs on one port.
    SERVE_FRONTEND: bool = True
    FRONTEND_DIR: str = str(PROJECT_DIR / "frontend")
    BACKEND_CORS_ORIGINS: List[str] = [
        "http://localhost:3000", "http://127.0.0.1:3000",
        "http://localhost:8123", "http://127.0.0.1:8123",
    ]

    # Optional AI review layer. The static engine always runs; AI adds findings on top.
    AI_ENABLED: bool = True
    AI_PROVIDER: Optional[str] = None  # openai | openrouter | gemini; auto-detected from keys when unset
    AI_MODEL: Optional[str] = None
    AI_TIMEOUT_SECONDS: int = 45
    OPENAI_API_KEY: Optional[str] = None
    OPENAI_BASE_URL: str = "https://api.openai.com/v1"
    OPENROUTER_API_KEY: Optional[str] = None
    GEMINI_API_KEY: Optional[str] = None

    # Optional: raises the GitHub API rate limit for repository imports (60/h -> 5000/h)
    GITHUB_TOKEN: Optional[str] = None

    # Limits
    MAX_FILES_PER_REVIEW: int = 25
    MAX_FILE_BYTES: int = 300_000
    MAX_TOTAL_BYTES: int = 1_500_000

    SEED_DEMO_DATA: bool = True

    model_config = SettingsConfigDict(env_file=str(BACKEND_DIR / ".env"), extra="ignore", case_sensitive=True)


def _resolve_secret(settings: Settings) -> str:
    if settings.SECRET_KEY and len(settings.SECRET_KEY) >= 32:
        return settings.SECRET_KEY
    if settings.SECRET_KEY:
        log.warning("SECRET_KEY is shorter than 32 characters; using it anyway. Generate a stronger one for production.")
        return settings.SECRET_KEY
    # Persist a generated key so sessions survive restarts in local development.
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    key_file = DATA_DIR / ".secret_key"
    if key_file.exists():
        return key_file.read_text().strip()
    key = secrets.token_urlsafe(48)
    key_file.write_text(key)
    try:
        key_file.chmod(0o600)
    except OSError:
        pass
    log.info("Generated a new SECRET_KEY at %s", key_file)
    return key


settings = Settings()
settings.SECRET_KEY = _resolve_secret(settings)
if settings.DATABASE_URL.startswith("sqlite:///./"):
    # Resolve relative SQLite paths against backend/ so the DB location doesn't depend on the cwd.
    settings.DATABASE_URL = f"sqlite:///{BACKEND_DIR / settings.DATABASE_URL[len('sqlite:///./'):]}"
