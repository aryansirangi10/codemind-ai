import os
import sys
import tempfile
from pathlib import Path

import pytest

# Configure an isolated database and disable external AI calls before the app is imported.
_tmp = tempfile.mkdtemp(prefix="codemind-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp}/test.db"
os.environ["AI_ENABLED"] = "false"
os.environ["SECRET_KEY"] = "test-secret-key-that-is-long-enough-for-hs256-signing"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.security import analyze_limiter, login_limiter  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(autouse=True)
def _reset_limits():
    login_limiter.reset()
    analyze_limiter.reset()


def register(client, email, password="correct-horse-1"):
    resp = client.post("/api/v1/auth/register", json={"email": email, "password": password, "full_name": "Test"})
    assert resp.status_code == 201, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.fixture
def auth(client):
    import uuid

    return register(client, f"user-{uuid.uuid4().hex[:8]}@example.com")
