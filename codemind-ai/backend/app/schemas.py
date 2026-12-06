"""Pydantic request/response models."""
from datetime import datetime, timezone
from typing import Dict, List, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, PlainSerializer, field_validator, model_validator
from typing_extensions import Annotated


def iso_utc(value: Optional[datetime]) -> Optional[str]:
    """SQLite drops tz info; every stored timestamp is UTC, so make that explicit for clients."""
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


UTCDateTime = Annotated[datetime, PlainSerializer(iso_utc, return_type=Optional[str])]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ------------------------------------------------------------------- auth
class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: Optional[str] = Field(default=None, max_length=120)


class UserUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, max_length=120)
    password: Optional[str] = Field(default=None, min_length=8, max_length=128)
    current_password: Optional[str] = None


class UserOut(ORM):
    id: int
    email: EmailStr
    full_name: Optional[str] = None
    created_at: Optional[UTCDateTime] = None


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


# --------------------------------------------------------------- projects
class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    repo_url: Optional[str] = Field(default=None, max_length=500)
    color: Optional[str] = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")


class ProjectUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    repo_url: Optional[str] = Field(default=None, max_length=500)
    color: Optional[str] = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")


class ProjectOut(ORM):
    id: int
    name: str
    description: Optional[str] = None
    repo_url: Optional[str] = None
    color: Optional[str] = None
    created_at: Optional[UTCDateTime] = None
    review_count: int = 0
    last_score: Optional[int] = None
    last_grade: Optional[str] = None
    avg_score: Optional[int] = None
    open_findings: int = 0
    last_review_at: Optional[UTCDateTime] = None


# ---------------------------------------------------------------- reviews
class FileIn(BaseModel):
    path: str = Field(min_length=1, max_length=500)
    content: str

    @field_validator("path")
    @classmethod
    def clean_path(cls, v: str) -> str:
        v = v.strip().replace("\\", "/").lstrip("/")
        if ".." in v.split("/"):
            raise ValueError("path must not contain '..'")
        return v or "main.txt"


class ReviewCreate(BaseModel):
    files: List[FileIn] = Field(default_factory=list)
    # Single-file shorthand
    code: Optional[str] = None
    file_name: Optional[str] = None
    language: Optional[str] = None
    project_id: Optional[int] = None
    title: Optional[str] = Field(default=None, max_length=255)
    use_ai: bool = True

    @model_validator(mode="after")
    def ensure_files(self):
        if not self.files and self.code is not None:
            self.files = [FileIn(path=self.file_name or "main.txt", content=self.code)]
        if not self.files:
            raise ValueError("Provide `files` or `code`.")
        if all(not f.content.strip() for f in self.files):
            raise ValueError("Submitted code is empty.")
        return self


class AnalyzeRequest(BaseModel):
    code: str = Field(max_length=60_000)
    file_name: Optional[str] = None
    language: Optional[str] = None


class FindingOut(ORM):
    id: Optional[int] = None
    rule_id: str
    title: str
    message: str
    category: str
    severity: str
    file_path: str
    line: int
    end_line: Optional[int] = None
    snippet: Optional[str] = None
    suggestion: Optional[str] = None
    fix_code: Optional[str] = None
    cwe: Optional[str] = None
    owasp: Optional[str] = None
    confidence: str = "high"
    source: str = "static"
    status: str = "open"


class FindingUpdate(BaseModel):
    status: str = Field(pattern=r"^(open|resolved|ignored)$")


class ReviewFileOut(ORM):
    id: Optional[int] = None
    path: str
    language: str
    content: str
    metrics: Optional[Dict] = None


class ScoreSet(BaseModel):
    overall: int
    grade: str
    security: int
    reliability: int
    performance: int
    maintainability: int
    documentation: int


class ReviewSummaryOut(BaseModel):
    id: int
    project_id: int
    project_name: Optional[str] = None
    title: str
    language: str
    engine: str
    status: str
    scores: ScoreSet
    finding_counts: Dict[str, int]
    open_findings: int
    created_at: Optional[UTCDateTime] = None
    duration_ms: Optional[int] = None


class ReviewOut(ReviewSummaryOut):
    summary: Optional[str] = None
    ai_summary: Optional[str] = None
    ai_error: Optional[str] = None
    score_notes: List[str] = Field(default_factory=list)
    stats: Dict = Field(default_factory=dict)
    files: List[ReviewFileOut] = Field(default_factory=list)
    findings: List[FindingOut] = Field(default_factory=list)


class AnalyzeOut(BaseModel):
    language: str
    scores: ScoreSet
    summary: str
    score_notes: List[str]
    stats: Dict
    findings: List[FindingOut]
    duration_ms: int


# -------------------------------------------------------------- assistant
class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    project_id: Optional[int] = None
    review_id: Optional[int] = None


class ChatMessageOut(ORM):
    id: int
    role: str
    content: str
    engine: Optional[str] = None
    project_id: Optional[int] = None
    review_id: Optional[int] = None
    created_at: Optional[UTCDateTime] = None


class ChatReply(BaseModel):
    reply: ChatMessageOut
    suggestions: List[str] = Field(default_factory=list)
