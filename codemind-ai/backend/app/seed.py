"""Demo account and sample reviews. Every score here is produced by the real engine."""
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.models import Project, Review, User
from app.schemas import FileIn, ReviewCreate
from app.security import hash_password
from app.services.review_service import run_review

log = logging.getLogger("codemind.seed")

DEMO_EMAIL = "dev@codemind.ai"
DEMO_PASSWORD = "password123"

AUTH_V1 = '''import sqlite3
import hashlib

JWT_SECRET = "sk-live-secret-token-998877"


def login(username, password):
    conn = sqlite3.connect("app.db")
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE username = '" + username + "' AND pw = '" + hashlib.md5(password.encode()).hexdigest() + "'")
    row = cursor.fetchone()
    try:
        audit(username)
    except:
        pass
    return row
'''

AUTH_V2 = '''import os
import sqlite3
import hashlib

JWT_SECRET = os.environ["JWT_SECRET"]


def login(username, password):
    """Return the user row when the credentials match."""
    conn = sqlite3.connect("app.db")
    cursor = conn.cursor()
    digest = hashlib.md5(password.encode()).hexdigest()
    cursor.execute("SELECT * FROM users WHERE username = ? AND pw = ?", (username, digest))
    row = cursor.fetchone()
    try:
        audit(username)
    except Exception:
        pass
    return row
'''

AUTH_V3 = '''import logging
import os
import sqlite3

import bcrypt

logger = logging.getLogger(__name__)
JWT_SECRET = os.environ["JWT_SECRET"]


def login(username: str, password: str):
    """Return the user row when the credentials match, otherwise None."""
    with sqlite3.connect("app.db") as conn:
        row = conn.execute("SELECT id, pw_hash FROM users WHERE username = ?", (username,)).fetchone()
    if row is None or not bcrypt.checkpw(password.encode(), row[1]):
        return None
    try:
        audit(username)
    except OSError:
        logger.exception("audit log write failed")
    return row
'''

ORDERS_JS = '''const express = require("express");
const router = express.Router();

router.get("/orders", async (req, res) => {
  const orders = await db.query("SELECT * FROM orders WHERE customer = '" + req.query.customer + "'");
  for (const order of orders.rows) {
    order.items = await db.query(`SELECT * FROM items WHERE order_id = ${order.id}`);
  }
  document.getElementById("count").innerHTML = req.query.customer;
  if (orders.rows.length == 0) {
    console.log("no orders");
  }
  res.json(orders.rows);
});

module.exports = router;
'''

BILLING_PY = '''import requests


def charge(customer_id, amount, retries=[]):
    """Charge a customer through the payments API."""
    for attempt in range(len(retries)):
        resp = requests.post("https://api.payments.example/charge", json={"id": customer_id, "amount": amount})
        if resp.status_code == 200:
            return resp.json()
    return None
'''


def seed_demo(db: Session) -> None:
    user = db.query(User).filter(User.email == DEMO_EMAIL).first()
    if user is None:
        user = User(email=DEMO_EMAIL, hashed_password=hash_password(DEMO_PASSWORD), full_name="Demo Developer")
        db.add(user)
        db.commit()
        db.refresh(user)
    has_reviews = db.query(Review).join(Project).filter(Project.owner_id == user.id).first()
    if has_reviews:
        return

    log.info("Seeding demo projects and reviews for %s", DEMO_EMAIL)
    api = Project(name="Auth Service", description="Login, sessions and token issuance.", color="#7C5CFF",
                  repo_url="https://github.com/example/auth-service", owner_id=user.id)
    web = Project(name="Storefront API", description="Express order endpoints and payments.", color="#FF5A4F",
                  repo_url="https://github.com/example/storefront", owner_id=user.id)
    db.add_all([api, web])
    db.commit()

    now = datetime.now(timezone.utc)
    plan = [
        (api, [("auth/login.py", AUTH_V1)], "Login: first pass", 9),
        (web, [("routes/orders.js", ORDERS_JS)], "Orders endpoint", 7),
        (api, [("auth/login.py", AUTH_V2)], "Login: parameterized SQL", 5),
        (web, [("billing/charge.py", BILLING_PY)], "Billing client", 3),
        (api, [("auth/login.py", AUTH_V3)], "Login: bcrypt + logging", 1),
    ]
    for project, files, title, days_ago in plan:
        payload = ReviewCreate(files=[FileIn(path=p, content=c) for p, c in files], project_id=project.id,
                               title=title, use_ai=False)
        review = run_review(db, user, payload)
        review.created_at = now - timedelta(days=days_ago, hours=2)
        db.commit()
