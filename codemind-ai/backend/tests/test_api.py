from tests.conftest import register

API = "/api/v1"
VULN = 'def f(c, n):\n    c.execute("SELECT * FROM t WHERE n = \'" + n + "\'")\n'


def test_health(client):
    body = client.get(f"{API}/health").json()
    assert body["status"] == "ok" and body["database"] == "ok" and body["ai"]["enabled"] is False


def test_frontend_is_served(client):
    resp = client.get("/")
    assert resp.status_code == 200 and "<html" in resp.text.lower()
    assert resp.headers["cache-control"] == "no-cache"


def test_demo_login_and_seeded_reviews(client):
    resp = client.post(f"{API}/auth/login", data={"username": "dev@codemind.ai", "password": "password123"})
    assert resp.status_code == 200
    headers = {"Authorization": f"Bearer {resp.json()['access_token']}"}
    reviews = client.get(f"{API}/reviews", headers=headers).json()
    assert len(reviews) >= 5
    assert reviews[0]["created_at"].endswith("Z")


def test_rejects_old_demo_bypass_token_and_garbage(client):
    for token in ("demo-jwt-session-token", "garbage", ""):
        assert client.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_bad_login(client):
    resp = client.post(f"{API}/auth/login", data={"username": "dev@codemind.ai", "password": "wrong"})
    assert resp.status_code == 401


def test_register_validation_and_duplicates(client):
    assert client.post(f"{API}/auth/register", json={"email": "nope", "password": "longenough"}).status_code == 422
    assert client.post(f"{API}/auth/register", json={"email": "a@b.co", "password": "short"}).status_code == 422
    register(client, "dup@example.com")
    assert client.post(f"{API}/auth/register", json={"email": "DUP@example.com", "password": "longenough"}).status_code == 409


def test_login_rate_limited(client):
    codes = [client.post(f"{API}/auth/login", data={"username": "x@y.co", "password": "nope"}).status_code for _ in range(12)]
    assert 429 in codes


def test_review_lifecycle(client, auth):
    project = client.post(f"{API}/projects", headers=auth, json={"name": "Core"}).json()
    resp = client.post(f"{API}/reviews", headers=auth, json={
        "project_id": project["id"], "files": [{"path": "db.py", "content": VULN}, {"path": "ui.js", "content": "var a = 1;\n"}]})
    assert resp.status_code == 201, resp.text
    review = resp.json()
    assert review["scores"]["grade"] == "F" and review["engine"] == "static"
    assert len(review["files"]) == 2 and review["finding_counts"]["critical"] == 1
    sql = next(f for f in review["findings"] if f["rule_id"] == "SEC002")

    resp = client.patch(f"{API}/reviews/{review['id']}/findings/{sql['id']}", headers=auth, json={"status": "resolved"})
    assert resp.json()["status"] == "resolved"
    assert client.patch(f"{API}/reviews/{review['id']}/findings/{sql['id']}", headers=auth, json={"status": "bogus"}).status_code == 422

    listed = client.get(f"{API}/reviews", headers=auth, params={"project_id": project["id"]}).json()
    assert [r["id"] for r in listed] == [review["id"]] and listed[0]["open_findings"] == review["open_findings"] - 1

    md = client.get(f"{API}/reviews/{review['id']}/report.md", headers=auth, params={"download": True})
    assert md.status_code == 200 and "SQL injection" in md.text and "attachment" in md.headers["content-disposition"]
    html = client.get(f"{API}/reviews/{review['id']}/report.html", headers=auth)
    assert html.status_code == 200 and "<script" not in html.text

    projects = client.get(f"{API}/projects", headers=auth).json()
    assert projects[0]["review_count"] == 1 and projects[0]["last_grade"] == "F"

    assert client.delete(f"{API}/reviews/{review['id']}", headers=auth).status_code == 204
    assert client.get(f"{API}/reviews/{review['id']}", headers=auth).status_code == 404


def test_review_defaults_to_scratchpad_and_single_file_shorthand(client, auth):
    review = client.post(f"{API}/reviews", headers=auth, json={"code": "const x = 1;\n", "language": "javascript"}).json()
    assert review["project_name"] == "Scratchpad" and review["files"][0]["path"] == "main.js"


def test_review_validation(client, auth):
    assert client.post(f"{API}/reviews", headers=auth, json={"code": "   "}).json()["detail"] == "Submitted code is empty."
    dup = {"files": [{"path": "a.py", "content": "x=1"}, {"path": "a.py", "content": "y=2"}]}
    assert client.post(f"{API}/reviews", headers=auth, json=dup).status_code == 422
    traversal = {"files": [{"path": "../etc/passwd", "content": "x"}]}
    assert client.post(f"{API}/reviews", headers=auth, json=traversal).status_code == 422
    big = {"code": "x = 1\n" * 60000}
    assert client.post(f"{API}/reviews", headers=auth, json=big).status_code == 413


def test_users_cannot_see_each_others_data(client, auth):
    other = register(client, "intruder@example.com")
    project = client.post(f"{API}/projects", headers=auth, json={"name": "Private"}).json()
    review = client.post(f"{API}/reviews", headers=auth, json={"code": VULN, "project_id": project["id"]}).json()

    assert client.get(f"{API}/reviews/{review['id']}", headers=other).status_code == 404
    assert client.get(f"{API}/reviews/{review['id']}/report.html", headers=other).status_code == 404
    assert client.delete(f"{API}/projects/{project['id']}", headers=other).status_code == 404
    assert client.post(f"{API}/reviews", headers=other, json={"code": "x=1", "project_id": project["id"]}).status_code == 404
    fid = review["findings"][0]["id"]
    assert client.patch(f"{API}/reviews/{review['id']}/findings/{fid}", headers=other, json={"status": "ignored"}).status_code == 404
    assert all(r["id"] != review["id"] for r in client.get(f"{API}/reviews", headers=other).json())


def test_project_crud(client, auth):
    p = client.post(f"{API}/projects", headers=auth, json={"name": "  Web  ", "color": "#112233"}).json()
    assert p["name"] == "Web" and p["color"] == "#112233"
    p = client.patch(f"{API}/projects/{p['id']}", headers=auth, json={"description": "Front end"}).json()
    assert p["description"] == "Front end"
    assert client.post(f"{API}/projects", headers=auth, json={"name": "x", "color": "red"}).status_code == 422
    assert client.delete(f"{API}/projects/{p['id']}", headers=auth).status_code == 204


def test_insights(client, auth):
    client.post(f"{API}/reviews", headers=auth, json={"code": VULN, "file_name": "a.py"})
    data = client.get(f"{API}/insights/overview", headers=auth).json()
    assert data["totals"]["reviews"] >= 1 and data["by_severity"]["critical"] >= 1
    assert data["top_rules"][0]["rule_id"] == "SEC002"


def test_assistant_offline(client, auth):
    empty = client.post(f"{API}/assistant/messages", headers=auth, json={"message": "Summarize my latest review"}).json()
    assert "don't have any reviews" in empty["reply"]["content"]
    client.post(f"{API}/reviews", headers=auth, json={"code": VULN, "file_name": "a.py"})
    reply = client.post(f"{API}/assistant/messages", headers=auth, json={"message": "What should I fix first?"}).json()
    assert reply["reply"]["engine"] == "offline" and "SQL injection" in reply["reply"]["content"]
    rule = client.post(f"{API}/assistant/messages", headers=auth, json={"message": "explain SEC005"}).json()
    assert "Hardcoded secret" in rule["reply"]["content"]
    history = client.get(f"{API}/assistant/messages", headers=auth).json()
    assert len(history) == 6 and history[0]["role"] == "user"
    assert client.delete(f"{API}/assistant/messages", headers=auth).status_code == 204


def test_public_analyze_and_rules(client):
    data = client.post(f"{API}/analyze", json={"code": "el.innerHTML = location.hash;", "file_name": "x.js"}).json()
    assert data["language"] == "javascript" and data["findings"][0]["rule_id"] == "SEC008"
    rules = client.get(f"{API}/rules").json()["rules"]
    assert len(rules) >= 35 and all(r["remediation"] for r in rules)
