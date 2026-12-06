# CodeMind AI

**Catch the bug before it ships, and fix it in one click.** CodeMind reviews source code for security holes, reliability bugs and performance traps in milliseconds. Each finding explains why it matters, and most come with a verified fix you can apply instantly.

![Python](https://img.shields.io/badge/python-3.9%2B-blue?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.110%2B-009688?logo=fastapi&logoColor=white)
![Tests](https://img.shields.io/badge/tests-65%20passing-22c55e)
![License](https://img.shields.io/badge/license-MIT-yellow)

- **38 rules, 12+ languages.** Python is analyzed on its real syntax tree. JavaScript, TypeScript, Java, Go, PHP, Ruby, C#, Kotlin, Rust, Swift and C/C++ use tuned pattern and structure rules. Every rule maps to CWE and OWASP Top 10 where relevant.
- **One-click auto-fix.** 21 rules produce machine-applicable patches, for example:
  - SQL injections become parameterized queries (`?` for sqlite3, `%s` for psycopg, `$1` for node-postgres).
  - Secrets move to environment variables, and `eval` becomes `ast.literal_eval`.
  - Mutable default arguments get a `None` guard.

  Each patch is shown as a red/green diff. Python patches are re-parsed before they're offered, so a fix can never leave the file broken. **Fix all** re-reviews the code and shows the score change, and **Undo** reverts it.
- **Review any GitHub repo.** Paste a public repository URL (or a folder link) and the Studio loads its most relevant source files, skipping vendored and generated code.
- **CLI for terminals and CI.** `./codemind scan src/` runs the same engine using only Python's standard library. It supports `--fix`, `--fail-on` exit codes and SARIF output for GitHub code scanning.
- **Explainable scoring.** Five weighted categories, severity gates (any critical finding caps the score at 45), and a written reason for every cap.
- **Optional AI reviewer.** Add an OpenAI, OpenRouter or Gemini key and one LLM pass looks for logic bugs that rules can't see. Its output is schema-validated and merged; if the call fails, the review still completes from the static engine and says why.
- **Inline suppressions.** `# codemind: ignore[SEC005]` (or `// …` in JS) silences a finding on that line; `codemind: ignore-file` in the first lines silences a file.
- **History, triage and reports.** Reviews are saved per project. Resolve or ignore findings, track the health trend, and export Markdown, standalone HTML or SARIF. The assistant answers "what should I fix first?" from your real review data, even offline.

---

## Quick start

```bash
git clone https://github.com/aryansirangi10/codemind-ai.git
cd codemind-ai
./run.sh
```

On first run the script creates `backend/.venv` and installs dependencies. It then serves the **API and the UI on one port** at http://localhost:8123.

> **Keep that terminal open.** The app only runs while `./run.sh` is running. If the browser shows *"localhost refused to connect"*, the server isn't running: start `./run.sh` again. Everything is on port **8123** (the old `localhost:3000` address no longer exists).

Sign in with the demo account (`dev@codemind.ai` / `password123`), which is seeded with sample reviews, or create your own. Press `?` anywhere in the app for keyboard shortcuts.

| Command | What it does |
| --- | --- |
| `./run.sh` | Start on port 8123 |
| `PORT=9000 ./run.sh` | Start on another port |
| `./run.sh --test` | Run the test suite |

### Command-line scanner

```bash
./codemind scan src/                                 # colored report; exits 1 if anything high or critical
./codemind scan src/ --fix                           # apply every safe auto-fix in place
./codemind scan . --fail-on critical                 # only fail on critical issues
./codemind scan . --format sarif -o codemind.sarif   # for GitHub code scanning
./codemind rules                                     # list the rule catalog
```

The CLI needs only Python 3.9+ with no packages installed, so it drops into any CI pipeline. A GitHub Actions example:

```yaml
- name: CodeMind scan
  run: PYTHONPATH=codemind-ai/backend python3 -m app.cli scan src --format sarif -o codemind.sarif --fail-on never
- name: Upload to code scanning
  uses: github/codeql-action/upload-sarif@v3
  with:
    sarif_file: codemind.sarif
```

### Running the tests

pytest is installed **inside `backend/.venv`**, not in your system Python. Run the tests one of these ways:

```bash
./run.sh --test                               # easiest: creates the venv if needed, then runs all 65 tests
backend/.venv/bin/python -m pytest            # direct, from the project root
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
| `GITHUB_TOKEN` | unset | Raises the GitHub API limit for repo imports (60 → 5,000 requests/hour) |
| `SEED_DEMO_DATA` | `true` | Create the demo account and sample reviews |

## API

Interactive docs are served at `/docs`. Every endpoint lives under `/api/v1`.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | – | Status, version, database, AI provider |
| `GET` | `/rules` | – | Full rule catalog (with `autofix` flags) |
| `POST` | `/analyze` | – | Stateless analysis of one snippet (rate limited, nothing stored) |
| `POST` | `/fix` | – | Apply specific patches, or (with `fixes` omitted) every safe fix in up to 4 passes; returns before/after scores |
| `POST` | `/auth/register`, `/auth/login` | – | Returns a JWT |
| `GET` / `PATCH` | `/auth/me` | ✓ | Profile, password change |
| `GET` / `POST` / `PATCH` / `DELETE` | `/projects[/{id}]` | ✓ | Project CRUD with health stats |
| `POST` | `/reviews` | ✓ | Review up to 25 files (`files: [{path, content}]`, `use_ai`) |
| `GET` | `/reviews?q=&project_id=&grade=` | ✓ | Search and filter reviews |
| `GET` / `DELETE` | `/reviews/{id}` | ✓ | Full review with files, findings and patches |
| `PATCH` | `/reviews/{id}/findings/{fid}` | ✓ | Triage: `open` / `resolved` / `ignored` |
| `GET` | `/reviews/{id}/report.md`, `.html`, `.sarif` | ✓ | Reports (`?download=true` for attachment) |
| `POST` | `/import/github` | ✓ | Fetch up to 25 source files from a public repository |
| `GET` | `/insights/overview` | ✓ | Dashboard aggregates and trend |
| `GET` / `POST` / `DELETE` | `/assistant/messages` | ✓ | Review assistant conversation |

```bash
curl -s localhost:8123/api/v1/fix -H 'Content-Type: application/json' \
  -d '{"code": "TOKEN = \"abcdef123456\"\nx = eval(y)\n", "file_name": "app.py"}'
```

## Project layout

```
codemind-ai/
├── run.sh                    # one-command launcher
├── codemind                  # command-line scanner (./codemind scan src/)
├── docker-compose.yml        # app + PostgreSQL
├── backend/
│   ├── app/
│   │   ├── main.py           # FastAPI app, serves /api/v1 and the frontend
│   │   ├── cli.py            # the CLI (standard library only)
│   │   ├── analysis/         # the engine: rules, Python AST, pattern rules, auto-fix patches, scoring
│   │   ├── services/         # review orchestration, LLM providers, GitHub import, SARIF, reports, assistant
│   │   ├── api/              # route modules
│   │   └── models.py, schemas.py, db.py, security.py, config.py, seed.py
│   └── tests/                # 65 tests: engine precision, auto-fix, API, auth isolation, AI layer, CLI
├── frontend/                 # dependency-free ES-module SPA (no build step)
│   ├── css/                  # tokens, components, motion, pages
│   └── js/                   # router, api client, ui kit, views
└── docs/ARCHITECTURE.md
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the engine, auto-fix, scoring and frontend work.

## License

MIT
