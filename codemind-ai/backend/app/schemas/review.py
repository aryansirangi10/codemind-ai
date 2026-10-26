from typing import Optional, List
from pydantic import BaseModel, ConfigDict, Field, model_validator
from datetime import datetime

class CodeUpload(BaseModel):
    file_name: Optional[str] = None
    code_content: Optional[str] = None
    code: Optional[str] = None
    project_id: Optional[int] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_code_payload(cls, data):
        if isinstance(data, dict):
            if data.get("code_content") is None and data.get("code") is not None:
                data["code_content"] = data["code"]
            if not data.get("file_name"):
                data["file_name"] = "submitted_code.py"
        return data

    @property
    def effective_code(self) -> str:
        return self.code_content or self.code or ""

class ReviewResultOut(BaseModel):
    id: int
    file_path: str
    line_number: Optional[int] = None
    category: str
    severity: str
    message: str
    original_code: Optional[str] = None
    suggested_code: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

class ReviewOut(BaseModel):
    id: int
    project_id: int
    repository_id: Optional[int] = None
    status: str
    overall_score: int
    security_score: int
    performance_score: int
    bugs_score: int
    complexity_score: int
    doc_score: int
    commit_sha: Optional[str] = None
    created_at: datetime
    score: Optional[int] = None
    results: List[ReviewResultOut] = Field(default_factory=list)
    findings: List[ReviewResultOut] = Field(default_factory=list)
    issues: List[ReviewResultOut] = Field(default_factory=list)
    summary: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)
