"""Import source files from a public GitHub repository.

Only api.github.com and raw.githubusercontent.com are ever contacted, and owner/repo/ref/path are validated
and URL-quoted, so a user-supplied URL can't steer the server to arbitrary hosts.
"""
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Dict, List, Optional, Tuple
from urllib.parse import quote

import requests

from app.analysis.languages import EXTENSIONS
from app.config import settings

URL_RE = re.compile(
    r"^(?:https?://(?:www\.)?github\.com/)?(?P<owner>[A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/(?P<repo>[A-Za-z0-9._-]{1,100}?)"
    r"(?:\.git)?(?:/(?:tree|blob)/(?P<rest>[^?#]+))?/?(?:[?#].*)?$"
)
SKIP_DIRS = {"node_modules", "vendor", "dist", "build", "out", ".git", "__pycache__", ".venv", "venv", "env",
             "site-packages", "third_party", "third-party", "coverage", ".next", ".nuxt", "target", "bin", "obj",
             ".tox", ".mypy_cache", ".pytest_cache", "bower_components", "Pods", "generated", ".github"}
SKIP_SUFFIXES = (".min.js", ".bundle.js", ".d.ts", ".pb.go", "_pb2.py", ".lock")
TEST_HINT = re.compile(r"(^|/)(tests?|__tests__|spec|specs)/|(_test|\.test|\.spec|test_)[^/]*$", re.IGNORECASE)
TIMEOUT = 15


class GitHubError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def parse_url(url: str, path: Optional[str] = None) -> Tuple[str, str, Optional[str], str]:
    m = URL_RE.match(url.strip())
    if not m:
        raise GitHubError("Enter a GitHub repository URL like https://github.com/owner/repo")
    ref, sub = None, ""
    if m.group("rest"):
        ref, _, sub = m.group("rest").partition("/")
    sub = (path or sub or "").strip("/")
    if ".." in sub.split("/"):
        raise GitHubError("Path must not contain '..'")
    return m.group("owner"), m.group("repo"), ref, sub


def _session() -> requests.Session:
    s = requests.Session()
    s.headers.update({"Accept": "application/vnd.github+json", "User-Agent": "codemind-ai-importer"})
    if settings.GITHUB_TOKEN:
        s.headers["Authorization"] = f"Bearer {settings.GITHUB_TOKEN}"
    return s


def _api(session: requests.Session, path: str) -> Dict:
    try:
        resp = session.get(f"https://api.github.com{path}", timeout=TIMEOUT)
    except requests.RequestException:
        raise GitHubError("Couldn't reach GitHub. Check the server's internet connection.", 502)
    if resp.status_code == 404:
        raise GitHubError("Repository, branch or path not found. Private repositories aren't supported.", 404)
    if resp.status_code in (403, 429):
        raise GitHubError("GitHub's rate limit was reached. Try again later or set GITHUB_TOKEN in backend/.env.", 429)
    if resp.status_code != 200:
        raise GitHubError(f"GitHub returned HTTP {resp.status_code}.", 502)
    return resp.json()


def _priority(item: Dict) -> Tuple:
    p = item["path"]
    return (bool(TEST_HINT.search(p)), p.count("/"), -int(item.get("size") or 0), p)


def import_repo(url: str, path: Optional[str] = None) -> Dict:
    owner, repo, ref, sub = parse_url(url, path)
    session = _session()
    info = _api(session, f"/repos/{quote(owner)}/{quote(repo)}")
    if info.get("private"):
        raise GitHubError("Private repositories aren't supported.", 403)
    ref = ref or info.get("default_branch") or "main"
    tree = _api(session, f"/repos/{quote(owner)}/{quote(repo)}/git/trees/{quote(ref, safe='')}?recursive=1")

    candidates, too_large = [], 0
    for item in tree.get("tree", []):
        p = item.get("path", "")
        if item.get("type") != "blob" or (sub and not (p == sub or p.startswith(sub + "/"))):
            continue
        parts = p.split("/")
        if any(seg in SKIP_DIRS or seg.startswith(".") for seg in parts[:-1]) or p.endswith(SKIP_SUFFIXES):
            continue
        ext = "." + parts[-1].rsplit(".", 1)[-1].lower() if "." in parts[-1] else ""
        if ext not in EXTENSIONS or ext in (".html", ".htm"):
            continue
        if int(item.get("size") or 0) > settings.MAX_FILE_BYTES:
            too_large += 1
            continue
        candidates.append(item)
    if not candidates:
        where = f" under '{sub}'" if sub else ""
        raise GitHubError(f"No supported source files found{where}.", 404)

    chosen, total = [], 0
    for item in sorted(candidates, key=_priority):
        size = int(item.get("size") or 0)
        if len(chosen) >= settings.MAX_FILES_PER_REVIEW or total + size > settings.MAX_TOTAL_BYTES:
            continue
        chosen.append(item)
        total += size

    def fetch(item) -> Optional[Dict]:
        raw = f"https://raw.githubusercontent.com/{quote(owner)}/{quote(repo)}/{quote(ref, safe='')}/{quote(item['path'])}"
        try:
            resp = session.get(raw, timeout=TIMEOUT)
            if resp.status_code != 200:
                return None
            text = resp.content.decode("utf-8")
        except (requests.RequestException, UnicodeDecodeError):
            return None
        return None if "\x00" in text else {"path": item["path"], "content": text}

    with ThreadPoolExecutor(max_workers=8) as pool:
        files: List[Dict] = [f for f in pool.map(fetch, chosen) if f]
    if not files:
        raise GitHubError("Couldn't download any files from the repository.", 502)
    files.sort(key=lambda f: f["path"])
    return {
        "repo": f"{owner}/{repo}", "ref": ref, "path": sub or None, "files": files,
        "candidates": len(candidates), "skipped_large": too_large,
        "truncated": len(candidates) > len(files) or bool(tree.get("truncated")),
        "html_url": info.get("html_url"), "description": info.get("description"),
    }
