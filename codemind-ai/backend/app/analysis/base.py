"""Core data types shared by every analyzer."""
from dataclasses import asdict, dataclass, field
from typing import Dict, List, Optional

SEVERITIES = ("critical", "high", "medium", "low", "info")
CATEGORIES = ("security", "reliability", "performance", "maintainability", "documentation")

SEVERITY_RANK = {s: i for i, s in enumerate(SEVERITIES)}


@dataclass(frozen=True)
class Rule:
    """Static description of a check. Findings reference rules by id."""

    id: str
    title: str
    category: str
    severity: str
    languages: tuple
    description: str
    remediation: str
    cwe: Optional[str] = None
    owasp: Optional[str] = None

    def to_dict(self) -> Dict:
        data = asdict(self)
        data["languages"] = list(self.languages)
        return data


@dataclass
class Finding:
    rule_id: str
    title: str
    message: str
    category: str
    severity: str
    file_path: str
    line: int = 1
    end_line: Optional[int] = None
    snippet: Optional[str] = None
    suggestion: Optional[str] = None
    fix_code: Optional[str] = None
    cwe: Optional[str] = None
    owasp: Optional[str] = None
    confidence: str = "high"
    source: str = "static"
    # Machine-applicable fix: list of line edits {"start", "end", "text"} (see analysis/fixes.py).
    patch: Optional[List[Dict]] = None

    def to_dict(self) -> Dict:
        return asdict(self)


@dataclass
class FileMetrics:
    path: str
    language: str
    total_lines: int = 0
    code_lines: int = 0
    comment_lines: int = 0
    blank_lines: int = 0
    functions: int = 0
    classes: int = 0
    documented_defs: int = 0
    public_defs: int = 0
    avg_complexity: float = 0.0
    max_complexity: int = 0
    max_nesting: int = 0

    def to_dict(self) -> Dict:
        return asdict(self)


@dataclass
class SourceFile:
    path: str
    content: str
    language: str = "text"
    lines: List[str] = field(default_factory=list)

    def __post_init__(self):
        self.content = self.content.replace("\r\n", "\n").replace("\r", "\n")
        self.lines = self.content.split("\n")

    def line_text(self, line: int) -> str:
        if 1 <= line <= len(self.lines):
            return self.lines[line - 1]
        return ""

    def snippet(self, start: int, end: Optional[int] = None, max_lines: int = 6) -> str:
        end = end or start
        end = min(end, start + max_lines - 1)
        chunk = self.lines[max(0, start - 1): max(0, end)]
        return "\n".join(chunk).rstrip()
