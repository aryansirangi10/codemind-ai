"""Auto-fix patches, suppressions, SARIF, CLI and GitHub import."""
import ast
import json

import pytest

from app.analysis import analyze_files
from app.analysis.engine import fix_all
from app.analysis.fixes import apply_fixes
from tests.conftest import register

API = "/api/v1"


def patch_for(code, rule_id, path="m.py"):
    f = next(f for f in analyze_files([(path, code)]).findings if f.rule_id == rule_id)
    assert f.patch, f"{rule_id} has no patch"
    new, applied, _ = apply_fixes(code, [(rule_id, f.patch)], "python" if path.endswith(".py") else "javascript")
    assert applied == [rule_id]
    return new


# ------------------------------------------------------------------ apply_fixes core
def test_apply_fixes_replace_insert_delete_and_order():
    code = "a\nb\nc"
    fixes = [("x", [{"start": 2, "end": 2, "text": "B"}]),
             ("imp1", [{"start": 1, "end": 0, "text": "import os"}]),
             ("imp2", [{"start": 1, "end": 0, "text": "import ast"}]),
             ("del", [{"start": 3, "end": 3, "text": None}])]
    new, applied, skipped = apply_fixes(code, fixes)
    assert new == "import ast\nimport os\na\nB" and skipped == []


def test_apply_fixes_skips_overlaps_and_garbage():
    code = "a\nb\nc"
    new, applied, skipped = apply_fixes(code, [
        ("one", [{"start": 2, "end": 3, "text": "X"}]),
        ("overlap", [{"start": 3, "end": 3, "text": "Y"}]),
        ("out-of-range", [{"start": 9, "end": 9, "text": "Z"}]),
        ("bad", [{"start": "x"}]),
    ])
    assert new == "a\nX" and applied == ["one"] and set(skipped) == {"overlap", "out-of-range", "bad"}


def test_python_fix_that_breaks_syntax_is_rejected():
    new, applied, skipped = apply_fixes("x = 1\n", [("bad", [{"start": 1, "end": 1, "text": "x = ("}])], "python")
    assert new == "x = 1\n" and skipped == ["bad"]


# ------------------------------------------------------------------ rule patches
def test_sql_patch_keeps_assignment_and_await_context():
    code = "import sqlite3\ndef f(c, n):\n    rows = c.execute(\"SELECT * FROM t WHERE n = '\" + n + \"'\").fetchall()\n    return rows\n"
    new = patch_for(code, "SEC002")
    assert 'rows = c.execute("SELECT * FROM t WHERE n = ?", (n,)).fetchall()' in new


def test_secret_patch_adds_import_after_docstring():
    code = '"""Module."""\nimport json\n\nTOKEN = "abcdef123456"\n'
    new = patch_for(code, "SEC005")
    assert new.splitlines()[:3] == ['"""Module."""', "import os", "import json"]
    assert 'TOKEN = os.environ["TOKEN"]' in new


def test_secret_patch_does_not_duplicate_existing_import():
    new = patch_for('import os\nTOKEN = "abcdef123456"\n', "SEC005")
    assert new.count("import os") == 1


def test_mutable_default_patch_inserts_guard_after_docstring():
    code = 'def f(items=[]):\n    """Doc."""\n    items.append(1)\n    return items\n'
    new = patch_for(code, "REL004")
    assert new == 'def f(items=None):\n    """Doc."""\n    if items is None:\n        items = []\n    items.append(1)\n    return items\n'


def test_swallowed_exception_patch_logs_but_keeps_behaviour():
    code = "def f():\n    try:\n        g()\n    except:\n        pass\n"
    new = patch_for(code, "REL003")
    assert "except Exception:" in new and 'logging.getLogger(__name__).exception("Ignored error")' in new
    assert new.startswith("import logging\n")


def test_requests_timeout_patch_handles_trailing_comma():
    code = "import requests\nrequests.get(\n    url,\n)\n"
    assert "url, timeout=10)" in patch_for(code, "REL007")


def test_non_ascii_lines_are_patched_by_character_not_byte():
    code = 'def f(x):\n    label = "héllo wörld"; return x == None\n'
    assert 'label = "héllo wörld"; return x is None' in patch_for(code, "REL005")


@pytest.mark.parametrize("code,rule,expected", [
    ('const API_KEY = "abcd1234efgh5678";\n', "SEC005", "const API_KEY = process.env.API_KEY;"),
    ("  el.innerHTML = name;\n", "SEC008", "  el.textContent = name;"),
    ("if (a == b) { go(); }\n", "REL009", "if (a === b) { go(); }"),
    ("var x = 1;\n", "MNT009", "let x = 1;"),
    ("  const r = await db.query(`SELECT * FROM t WHERE id = ${id}`);\n", "SEC002",
     '  const r = await db.query("SELECT * FROM t WHERE id = $1", [id]);'),
])
def test_javascript_patches(code, rule, expected):
    assert patch_for(code, rule, "a.js").splitlines()[0] == expected


def test_loose_equality_inside_string_is_not_patched():
    f = next(f for f in analyze_files([("a.js", 'if (a == b) log("x == y");\n')]).findings if f.rule_id == "REL009")
    assert f.patch is None


def test_fix_all_reaches_clean_and_parses():
    code = ("import sqlite3, hashlib\nSECRET = \"abcdefgh12345\"\n\n\ndef f(c, n, seen=[]):\n    \"\"\"Doc.\"\"\"\n"
            "    c.execute(\"SELECT * FROM t WHERE n = '\" + n + \"'\")\n    if n == None or n is 'x':\n"
            "        return eval(n)\n    return hashlib.md5(n.encode()).hexdigest()\n")
    new, applied, before, after = fix_all("m.py", code)
    ast.parse(new)
    assert before.scores["grade"] == "F" and after.scores["grade"] == "A"
    assert not [f for f in after.findings if f.severity in ("critical", "high")]


# ------------------------------------------------------------------ suppressions
def test_inline_suppression_by_rule_and_blanket():
    code = ('API_KEY = "abcdef123456"  # codemind: ignore[SEC005]\n'
            '# codemind: ignore\nB = eval(x)\n'
            'C = eval(y)  # codemind: ignore[SEC005]\n')
    r = analyze_files([("m.py", code)])
    assert [(f.rule_id, f.line) for f in r.findings] == [("SEC001", 4)]
    assert r.stats()["suppressed"] == 2 and "suppressed" in r.summary()


def test_file_level_suppression():
    r = analyze_files([("m.py", "# codemind: ignore-file\neval(x)\n")])
    assert r.findings == [] and r.suppressed == 1


# ------------------------------------------------------------------ API
def test_fix_endpoint_all_and_explicit(client):
    code = 'TOKEN = "abcdef123456"\nx = eval(y)\n'
    data = client.post(f"{API}/fix", json={"code": code, "file_name": "a.py"}).json()
    assert data["changed"] and data["grade_before"] == "F" and data["score_after"] > data["score_before"]
    assert "os.environ" in data["code"] and "ast.literal_eval" in data["code"]

    analysis = client.post(f"{API}/analyze", json={"code": code, "file_name": "a.py"}).json()
    sec = next(f for f in analysis["findings"] if f["rule_id"] == "SEC005")
    explicit = client.post(f"{API}/fix", json={"code": code, "file_name": "a.py",
                                              "fixes": [{"id": "s", "edits": sec["patch"]}]}).json()
    assert explicit["applied"] == ["s"] and "eval(y)" in explicit["code"]


def test_review_findings_carry_patches_and_sarif(client):
    auth = register(client, "sarif@example.com")
    review = client.post(f"{API}/reviews", headers=auth, json={"code": "x = eval(y)\n", "file_name": "a.py"}).json()
    assert review["findings"][0]["patch"]
    resp = client.get(f"{API}/reviews/{review['id']}/report.sarif", headers=auth, params={"download": True})
    sarif = resp.json()
    assert resp.headers["content-type"].startswith("application/sarif+json")
    assert sarif["version"] == "2.1.0" and sarif["runs"][0]["results"][0]["ruleId"] == "SEC001"


class FakeResponse:
    def __init__(self, status=200, payload=None, content=b""):
        self.status_code, self._payload, self.content = status, payload, content

    def json(self):
        return self._payload


def test_github_import_filters_and_prioritizes(client, monkeypatch):
    from app.services import github

    tree = {"tree": [
        {"path": "src/app.py", "type": "blob", "size": 40},
        {"path": "src/util.js", "type": "blob", "size": 20},
        {"path": "tests/test_app.py", "type": "blob", "size": 10},
        {"path": "node_modules/x/index.js", "type": "blob", "size": 10},
        {"path": "dist/app.min.js", "type": "blob", "size": 10},
        {"path": "README.md", "type": "blob", "size": 10},
        {"path": "huge.py", "type": "blob", "size": 10_000_000},
    ]}
    calls = []

    def fake_get(self, url, timeout):
        calls.append(url)
        if url.endswith("/repos/acme/shop"):
            return FakeResponse(payload={"default_branch": "main", "private": False, "html_url": "https://github.com/acme/shop"})
        if "/git/trees/main" in url:
            return FakeResponse(payload=tree)
        return FakeResponse(content=f"# {url.rsplit('/', 1)[-1]}\nx = eval(y)\n".encode())

    monkeypatch.setattr(github.requests.Session, "get", fake_get)
    auth = register(client, "gh@example.com")
    data = client.post(f"{API}/import/github", headers=auth, json={"url": "https://github.com/acme/shop"}).json()
    assert [f["path"] for f in data["files"]] == ["src/app.py", "src/util.js", "tests/test_app.py"]
    assert data["skipped_large"] == 1 and data["ref"] == "main"
    assert all(u.startswith(("https://api.github.com/", "https://raw.githubusercontent.com/acme/shop/main/")) for u in calls)


@pytest.mark.parametrize("url", ["https://evil.com/acme/shop", "http://github.com.evil.com/a/b", "file:///etc/passwd",
                                 "https://github.com/acme/shop/tree/main/../../x"])
def test_github_import_rejects_bad_urls(client, url):
    auth = register(client, f"bad{abs(hash(url))}@example.com")
    resp = client.post(f"{API}/import/github", headers=auth, json={"url": url})
    assert resp.status_code == 400


def test_github_import_requires_auth(client):
    assert client.post(f"{API}/import/github", json={"url": "https://github.com/a/b"}).status_code == 401


# ------------------------------------------------------------------ CLI
def test_cli_scan_fix_and_exit_codes(tmp_path, capsys):
    from app.cli import main

    src = tmp_path / "app.py"
    src.write_text('API_KEY = "abcdef123456"\ndef f(x):\n    """Doc."""\n    return eval(x)\n')
    (tmp_path / "node_modules").mkdir()
    (tmp_path / "node_modules" / "skip.js").write_text("eval(x)")

    assert main(["scan", str(tmp_path), "--no-color"]) == 1
    out = capsys.readouterr().out
    assert "SEC001" in out and "skip.js" not in out and "--fix" in out

    assert main(["scan", str(tmp_path), "--fail-on", "never"]) == 0
    assert main(["scan", str(src), "--format", "sarif", "-o", str(tmp_path / "r.sarif")]) == 1
    assert json.loads((tmp_path / "r.sarif").read_text())["version"] == "2.1.0"

    assert main(["scan", str(tmp_path), "--fix", "--no-color"]) == 0
    fixed = src.read_text()
    assert "ast.literal_eval(x)" in fixed and 'os.environ["API_KEY"]' in fixed
