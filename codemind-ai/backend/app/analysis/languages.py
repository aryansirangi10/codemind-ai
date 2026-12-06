"""Language detection from file extensions with a content-sniffing fallback."""
import os
import re

EXTENSIONS = {
    ".py": "python", ".pyw": "python",
    ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript", ".jsx": "javascript",
    ".ts": "typescript", ".tsx": "typescript",
    ".java": "java", ".kt": "kotlin",
    ".go": "go",
    ".php": "php",
    ".rb": "ruby",
    ".cs": "csharp",
    ".c": "c", ".h": "c", ".cpp": "cpp", ".cc": "cpp", ".hpp": "cpp",
    ".rs": "rust",
    ".swift": "swift",
    ".sql": "sql",
    ".sh": "shell", ".bash": "shell",
    ".html": "html", ".htm": "html",
}

LANGUAGE_LABELS = {
    "python": "Python", "javascript": "JavaScript", "typescript": "TypeScript",
    "java": "Java", "kotlin": "Kotlin", "go": "Go", "php": "PHP", "ruby": "Ruby",
    "csharp": "C#", "c": "C", "cpp": "C++", "rust": "Rust", "swift": "Swift",
    "sql": "SQL", "shell": "Shell", "html": "HTML", "text": "Plain text",
}

# Languages whose comments start with //
C_STYLE = {"javascript", "typescript", "java", "kotlin", "go", "php", "csharp", "c", "cpp", "rust", "swift"}
HASH_STYLE = {"python", "ruby", "shell"}

_SNIFFERS = [
    ("python", re.compile(r"^\s*(def |class |import |from \w+ import )", re.M)),
    ("go", re.compile(r"^\s*package \w+|^\s*func \w+\(", re.M)),
    ("java", re.compile(r"^\s*(public|private|protected) (static )?(class|void|[\w<>]+ \w+\()", re.M)),
    ("php", re.compile(r"<\?php")),
    ("typescript", re.compile(r":\s*(string|number|boolean)\b|^\s*interface \w+", re.M)),
    ("javascript", re.compile(r"\b(const|let|var) \w+\s*=|function\s*\w*\(|=>|require\(", re.M)),
]


def detect_language(path: str, content: str = "") -> str:
    ext = os.path.splitext(path or "")[1].lower()
    if ext in EXTENSIONS:
        return EXTENSIONS[ext]
    for lang, pattern in _SNIFFERS:
        if pattern.search(content or ""):
            return lang
    return "text"


def default_filename(language: str) -> str:
    for ext, lang in EXTENSIONS.items():
        if lang == language:
            return f"main{ext}"
    return "main.txt"


def is_comment_line(stripped: str, language: str) -> bool:
    if not stripped:
        return False
    if language in HASH_STYLE and stripped.startswith("#"):
        return True
    if language in C_STYLE and (stripped.startswith("//") or stripped.startswith("/*") or stripped.startswith("*")):
        return True
    if language == "php" and stripped.startswith("#"):
        return True
    if language == "sql" and stripped.startswith("--"):
        return True
    if language == "html" and stripped.startswith("<!--"):
        return True
    return False
