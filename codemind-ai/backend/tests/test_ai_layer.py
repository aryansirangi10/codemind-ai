"""The AI layer is optional; these tests mock the provider to verify parsing, validation and merging."""
import json

from app.config import settings
from app.services import llm
from tests.conftest import register

AI_REPLY = json.dumps({
    "summary": "Division by zero when the list is empty.",
    "findings": [
        {"file_path": "avg.py", "line": 2, "title": "Empty list crash", "category": "bug", "severity": "HIGH",
         "message": "len(xs) is 0 for an empty list.", "suggestion": "Guard against empty input.", "fix_code": "if not xs:\n    return 0.0"},
        {"file_path": "avg.py", "line": 999, "title": "Bad line", "category": "weird", "severity": "nope", "message": "clamped"},
        {"file_path": "other.py", "line": 1, "title": "Unknown file", "category": "security", "severity": "low", "message": "remapped"},
        {"file_path": "avg.py", "line": 1, "title": "No message", "category": "security", "severity": "low", "message": ""},
        "not-a-dict",
    ],
})


def _enable(monkeypatch, reply):
    monkeypatch.setattr(settings, "AI_ENABLED", True)
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "test-key")

    def fake_chat(system, messages, json_mode=False):
        if isinstance(reply, Exception):
            raise reply
        return "```json\n" + reply + "\n```"

    monkeypatch.setattr(llm, "chat", fake_chat)


def test_ai_findings_are_validated_and_merged(client, monkeypatch):
    _enable(monkeypatch, AI_REPLY)
    auth = register(client, "ai-user@example.com")
    review = client.post("/api/v1/reviews", headers=auth,
                         json={"files": [{"path": "avg.py", "content": "def avg(xs):\n    return sum(xs) / len(xs)\n"}]}).json()
    assert review["engine"] == "static+openai:gpt-4o-mini"
    assert review["ai_summary"] == "Division by zero when the list is empty."
    ai = [f for f in review["findings"] if f["source"] == "ai"]
    # Empty-message and non-dict items are dropped; with a single file, a mangled path is mapped onto it.
    assert len(ai) == 3 and all(f["file_path"] == "avg.py" for f in ai)
    crash = next(f for f in ai if f["title"] == "Empty list crash")
    assert crash["category"] == "reliability" and crash["severity"] == "high" and crash["rule_id"] == "AI-REL"
    clamped = next(f for f in ai if f["title"] == "Bad line")
    assert clamped["line"] == 2 and clamped["category"] == "maintainability" and clamped["severity"] == "medium"


def test_ai_failure_falls_back_to_static(client, monkeypatch):
    _enable(monkeypatch, llm.AIError("AI provider returned HTTP 401: invalid key"))
    auth = register(client, "ai-fail@example.com")
    review = client.post("/api/v1/reviews", headers=auth, json={"code": "def f(x):\n    return eval(x)\n", "file_name": "a.py"}).json()
    assert review["engine"] == "static" and "401" in review["ai_error"]
    assert any(f["rule_id"] == "SEC001" for f in review["findings"])


def test_use_ai_false_skips_provider(client, monkeypatch):
    _enable(monkeypatch, AssertionError("should not be called"))
    auth = register(client, "ai-off@example.com")
    review = client.post("/api/v1/reviews", headers=auth, json={"code": "x = 1\n", "file_name": "a.py", "use_ai": False}).json()
    assert review["engine"] == "static" and review["ai_error"] is None
