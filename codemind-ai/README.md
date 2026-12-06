# CodeMind AI

**Catch the bug before it ships.** CodeMind reviews source code for security holes, reliability bugs and performance traps in milliseconds. Each finding explains why it matters and comes with a fix you can paste.

![Python](https://img.shields.io/badge/python-3.9%2B-blue?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.110%2B-009688?logo=fastapi&logoColor=white)
![Tests](https://img.shields.io/badge/tests-35%20passing-22c55e)
![License](https://img.shields.io/badge/license-MIT-yellow)

- **38 rules, 12+ languages.** Python is analyzed on its real syntax tree. JavaScript, TypeScript, Java, Go, PHP, Ruby, C#, Kotlin, Rust, Swift and C/C++ use tuned pattern and structure rules. Every rule maps to CWE and OWASP Top 10 where relevant.
- **Fixes you can paste.** SQL injections are rewritten into parameterized queries straight from the AST (`?` for sqlite3, `%s` for psycopg, `$1` for node-postgres). Secrets move to environment variables, and swallowed exceptions get proper handling.
- **Explainable scoring.** Five weighted categories, severity gates (any critical finding caps the score at 45), and a written reason for every cap.
- **Optional AI reviewer.** Add an OpenAI, OpenRouter or Gemini key and one LLM pass looks for logic bugs that rules can't see. Its output is schema-validated and merged; if the call fails, the review still completes from the static engine and says why.
- **History and triage.** Reviews are saved per project. Resolve or ignore findings and track the health trend on the dashboard.
- **Reports and assistant.** Export Markdown or standalone HTML reports. The assistant answers "what should I fix first?" from your real review data, even offline.

---

## Quick start

```bash
git clone https://github.com/aryansirangi10/codemind-ai.git
cd codemind-ai
./run.sh
```

That's it. On first run the script creates `backend/.venv` and installs dependencies. It then serves the **API and the UI on one port** at http://localhost:8123.

> **Keep that terminal open.** The app only runs while `./run.sh` is running. If the browser shows *"localhost refused to connect"*, the server isn't running: start `./run.sh` again. The old `localhost:3000` frontend address no longer exists; everything is on **8123**.

Sign in with the demo account (`dev@codemind.ai` / `password123`), which is seeded with sample reviews, or create your own.

| Command | What it does |
| --- | --- |
| `./run.sh` | Start on port 8123 |
| `PORT=9000 ./run.sh` | Start on another port |
| `./run.sh --test` | Run the test suite |

### Running the tests

pytest is installed **inside `backend/.venv`**, not in your system Python. Run the tests one of these ways:

```bash
./run.sh --test                          # easiest: creates the venv if needed, then runs all 35 tests
backend/.venv/bin/python -m pytest       # direct, from the project root
source backend/.venv/bin/activate && pytest   # or activate the venv first
```

If you see `command not found: pytest` or `No module named pytest`, you are using the system Python. Use one of the commands above.

**VS Code:** the repo ships `.vscode/settings.json`, so the Testing panel (beaker icon) finds the tests automatically. If it shows nothing, run **Python: Select Interpreter** and pick `backend/.venv/bin/python`.

### Manual setup

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8123
```

### Docker (with PostgreSQL)

```bash
SECRET_KEY=$(python3 -c "import secrets; print(secrets.token_urlsafe(48))") docker compose up --build
```

Then open http://localhost:8123.

## Configuration

Everything is optional. Copy `backend/.env.example` to `backend/.env`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | SQLite at `backend/data/codemind.db` | Any SQLAlchemy URL (PostgreSQL supported) |
| `SECRET_KEY` | generated, stored in `backend/data/.secret_key` | JWT signing key |
| `OPENAI_API_KEY` / `OPENROUTER_API_KEY` / `GEMINI_API_KEY` | unset | Enables the AI reviewer (first key found wins) |
| `AI_PROVIDER`, `AI_MODEL` | auto | Force a provider / model |
| `OPENAI_BASE_URL` | OpenAI | Any OpenAI-compatible endpoint |
| `SEED_DEMO_DATA` | `true` | Create the demo account and sample reviews |

## API

Interactive docs are served at `/docs`. Every endpoint lives under `/api/v1`.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | – | Status, version, database, AI provider |
| `GET` | `/rules` | – | Full rule catalog |
| `POST` | `/analyze` | – | Stateless analysis of one snippet (rate limited, nothing stored) |
| `POST` | `/auth/register`, `/auth/login` | – | Returns a JWT |
| `GET` / `PATCH` | `/auth/me` | ✓ | Profile, password change |
| `GET` / `POST` / `PATCH` / `DELETE` | `/projects[/{id}]` | ✓ | Project CRUD with health stats |
| `POST` | `/reviews` | ✓ | Review up to 25 files (`files: [{path, content}]`, `use_ai`) |
| `GET` | `/reviews?q=&project_id=&grade=` | ✓ | Search and filter reviews |
| `GET` / `DELETE` | `/reviews/{id}` | ✓ | Full review with files and findings |
| `PATCH` | `/reviews/{id}/findings/{fid}` | ✓ | Triage: `open` / `resolved` / `ignored` |
| `GET` | `/reviews/{id}/report.md`, `/report.html` | ✓ | Reports (`?download=true` for attachment) |
| `GET` | `/insights/overview` | ✓ | Dashboard aggregates and trend |
| `GET` / `POST` / `DELETE` | `/assistant/messages` | ✓ | Review assistant conversation |

```bash
curl -s localhost:8123/api/v1/analyze -H 'Content-Type: application/json' \
  -d '{"code": "cursor.execute(\"SELECT * FROM t WHERE id = \" + uid)", "file_name": "db.py"}'
```

## Project layout

```
codemind-ai/
├── run.sh                    # one-command launcher
├── docker-compose.yml        # app + PostgreSQL
├── backend/
│   ├── app/
│   │   ├── main.py           # FastAPI app, serves /api/v1 and the frontend
│   │   ├── analysis/         # the engine: rules, Python AST, pattern rules, scoring
│   │   ├── services/         # review orchestration, LLM providers, reports, assistant
│   │   ├── api/              # route modules
│   │   └── models.py, schemas.py, db.py, security.py, config.py, seed.py
│   └── tests/                # 35 tests: engine precision, API, auth isolation, AI layer
├── frontend/                 # dependency-free ES-module SPA (no build step)
│   ├── css/                  # tokens, components, motion, pages
│   └── js/                   # router, api client, ui kit, views
└── docs/ARCHITECTURE.md
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the engine, scoring and frontend work.

## License

MIT
