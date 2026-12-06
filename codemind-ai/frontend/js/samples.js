/* Sample snippets for the studio and landing demo. */
export const SAMPLES = [
  {
    id: "py-auth", label: "Python login (vulnerable)", tone: "critical", path: "auth/login.py",
    code: `import sqlite3
import hashlib

JWT_SECRET = "sk-live-secret-token-998877"


def authenticate_user(username, password, attempts=[]):
    conn = sqlite3.connect("app.db")
    cursor = conn.cursor()
    digest = hashlib.md5(password.encode()).hexdigest()
    cursor.execute("SELECT * FROM users WHERE username = '" + username + "' AND pw = '" + digest + "'")
    user = cursor.fetchone()
    try:
        attempts.append(username)
    except:
        pass
    if user == None:
        return eval("{'ok': False}")
    return user
`,
  },
  {
    id: "js-orders", label: "Express route (N+1 + XSS)", tone: "high", path: "routes/orders.js",
    code: `const express = require("express");
const router = express.Router();

router.get("/orders", async (req, res) => {
  const orders = await db.query("SELECT * FROM orders WHERE customer = '" + req.query.customer + "'");
  for (const order of orders.rows) {
    order.items = await db.query(\`SELECT * FROM items WHERE order_id = \${order.id}\`);
  }
  document.getElementById("count").innerHTML = req.query.customer;
  if (orders.rows.length == 0) {
    console.log("no orders");
  }
  try {
    audit(req.user);
  } catch (err) {}
  res.json(orders.rows);
});

module.exports = router;
`,
  },
  {
    id: "py-billing", label: "Billing client (reliability)", tone: "medium", path: "billing/client.py",
    code: `import requests
import pickle


def load_cached_invoice(blob):
    return pickle.loads(blob)


def charge(customer_id, amount, retries=[]):
    for attempt in range(len(retries)):
        resp = requests.post("https://api.payments.example/charge", json={"id": customer_id, "amount": amount})
        if resp.status_code == 200:
            return resp.json()
    return None
`,
  },
  {
    id: "py-clean", label: "Secure Python (clean)", tone: "good", path: "users/repository.py",
    code: `import logging
import os
import sqlite3

logger = logging.getLogger(__name__)
DATABASE = os.environ.get("DATABASE_PATH", "app.db")


def fetch_user(user_id: int):
    """Return (id, email) for the user, or None when it does not exist."""
    with sqlite3.connect(DATABASE) as conn:
        row = conn.execute("SELECT id, email FROM users WHERE id = ?", (user_id,)).fetchone()
    if row is None:
        logger.info("user %s not found", user_id)
    return row
`,
  },
];

export const LANDING_SAMPLE = SAMPLES[0];
