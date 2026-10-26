import pytest
from fastapi.testclient import TestClient
from app.main import app, seed_mock_data
from app.core.config import settings

@pytest.fixture(autouse=True, scope="session")
def setup_test_db():
    seed_mock_data()

client = TestClient(app)


def test_read_health():
    """
    Test the health check endpoint returns online status.
    """
    response = client.get(f"{settings.API_V1_STR}/health/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "online"
    assert "database" in data

def test_auth_registration():
    """
    Test registering a new user is handled correctly.
    """
    email = f"test-dev-{hash('test')}@codemind.ai"
    payload = {
        "email": email,
        "password": "strongpassword123",
        "full_name": "Test Suite Runner",
        "role": "developer"
    }
    
    response = client.post(
        f"{settings.API_V1_STR}/auth/register",
        json=payload
    )
    assert response.status_code == 201
    data = response.json()
    assert data["email"] == email
    assert data["role"] == "developer"
    assert "id" in data


def test_review_submission_accepts_code_payload_and_returns_score():
    """The UI posts raw code; the API must accept that contract and return a score."""
    user_payload = {
        "username": "dev@codemind.ai",
        "password": "password123"
    }
    token_response = client.post(
        f"{settings.API_V1_STR}/auth/login",
        data=user_payload
    )
    assert token_response.status_code == 200, token_response.text
    token = token_response.json()["access_token"]

    code = "def query_db(token):\n    return db.execute('SELECT * FROM users WHERE token = ' + token)"
    response = client.post(
        f"{settings.API_V1_STR}/reviews/",
        json={"project_id": 1, "code": code},
        headers={"Authorization": f"Bearer {token}"}
    )

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["overall_score"] >= 0
    assert data["overall_score"] <= 100
    assert "findings" in data or "results" in data


def test_dangerous_code_scores_below_75():
    """A deliberately vulnerable sample should be penalized heavily and not pass as a healthy code review."""
    user_payload = {
        "username": "dev@codemind.ai",
        "password": "password123"
    }
    token_response = client.post(
        f"{settings.API_V1_STR}/auth/login",
        data=user_payload
    )
    assert token_response.status_code == 200, token_response.text
    token = token_response.json()["access_token"]

    code = '''def insecure_login(username, password):
    query = "SELECT * FROM users WHERE username = '" + username + "' AND password = '" + password + "'"
    return db.execute(query)


def process_user(data):
    try:
        if data['admin']:
            print('admin mode')
    except:
        pass

    total = 0
    for i in range(len(data['items'])):
        for j in range(len(data['items'])):
            for k in range(len(data['items'])):
                total += data['items'][i] * data['items'][j] * data['items'][k]
    return total


def save_file(path, content):
    with open(path, 'w') as f:
        f.write(content)
        return True
'''

    response = client.post(
        f"{settings.API_V1_STR}/reviews/",
        json={"project_id": 1, "file_name": "demo.py", "code_content": code},
        headers={"Authorization": f"Bearer {token}"}
    )

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["overall_score"] < 75, data
    assert len(data["findings"]) >= 3, data
