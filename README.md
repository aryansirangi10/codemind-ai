<p align="center">
  <img src="codemind-ai/docs/images/logo.svg" width="84" alt="CodeMind AI logo">
</p>

<h1 align="center">CodeMind AI</h1>

<p align="center">
  <b>Catch the bug before it ships, and fix it in one click.</b><br>
  A code reviewer that finds security holes, reliability bugs and performance traps in milliseconds,<br>
  explains why each one matters, and applies verified fixes for you.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/python-3.9%2B-3776AB?logo=python&logoColor=white" alt="Python 3.9+">
  <img src="https://img.shields.io/badge/FastAPI-0.110%2B-009688?logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/rules-38-7c5cff" alt="38 rules">
  <img src="https://img.shields.io/badge/auto--fix-21%20rules-22c55e" alt="Auto-fix for 21 rules">
  <img src="https://img.shields.io/badge/tests-65%20passing-22c55e" alt="65 tests passing">
  <img src="https://img.shields.io/badge/license-MIT-yellow" alt="MIT license">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#see-it-in-action">Screenshots</a> ·
  <a href="#command-line-and-ci">CLI &amp; CI</a> ·
  <a href="#api">API</a> ·
  <a href="codemind-ai/docs/ARCHITECTURE.md">Architecture</a>
</p>

<p align="center">
  <img src="codemind-ai/docs/images/hero.png" alt="CodeMind AI landing page: a code window scanned for bugs, then fixed, with the health score climbing from F to A" width="100%">
</p>

---

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎯 Precise detection</h3>
      38 rules across <b>12+ languages</b>, mapped to CWE and OWASP Top 10. Python is analyzed on its real syntax tree, with SQL taint tracking, so findings point at the exact call instead of a regex guess. Negative tests guard against false positives.
    </td>
    <td width="50%" valign="top">
      <h3>🪄 One-click auto-fix</h3>
      21 rules generate verified patches: SQL injection becomes a parameterized query, secrets move to environment variables, <code>eval</code> becomes <code>ast.literal_eval</code>, and more. You see a red/green diff before applying. <b>Fix all</b> re-reviews and shows the score change, and <b>Undo</b> reverts it.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>📊 Explainable scoring</h3>
      Five weighted categories (security, reliability, performance, maintainability, documentation), severity gates, and a written reason for every cap. A file with a critical vulnerability can never get a passing grade.
    </td>
    <td valign="top">
      <h3>🐙 Review any GitHub repo</h3>
      Paste a public repository URL, or a link to one folder, and the Studio loads its most relevant source files. Vendored, generated and minified code is skipped automatically.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>⌨️ CLI for terminals and CI</h3>
      <code>./codemind scan src/</code> runs the same engine with <b>only Python's standard library</b>. It supports <code>--fix</code> to repair files in place, exit codes that fail the build, and SARIF output for GitHub code scanning.
    </td>
    <td valign="top">
      <h3>✨ Optional AI reviewer</h3>
      Add an OpenAI, OpenRouter or Gemini key and an LLM pass looks for logic bugs that rules can't see. Its output is validated before it's shown, and if the call fails the review still completes.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>🗂️ History, triage and reports</h3>
      Reviews are saved per project with a health trend over time. Mark findings resolved or ignored, and export Markdown, standalone HTML or SARIF reports.
    </td>
    <td valign="top">
      <h3>💬 Review assistant</h3>
      Ask "what should I fix first?" or "explain SEC002". Answers come from your actual review data and the rule catalog, and work fully offline.
    </td>
  </tr>
</table>

## See it in action

<table>
  <tr>
    <td width="50%"><img src="codemind-ai/docs/images/studio-review.png" alt="Review Studio showing findings on vulnerable Python code with a health score of 45 (F)"></td>
    <td width="50%"><img src="codemind-ai/docs/images/studio-fixed.png" alt="The same code after Fix all: health 92 (A), up 47 points"></td>
  </tr>
  <tr>
    <td align="center"><b>Before:</b> the Studio finds 8 issues and grades the file F (45).</td>
    <td align="center"><b>After Fix all:</b> 7 verified fixes are applied and the file re-reviews at A (92).</td>
  </tr>
  <tr>
    <td><img src="codemind-ai/docs/images/review-diff.png" alt="Saved review with an auto-fix diff preview beside the highlighted source"></td>
    <td><img src="codemind-ai/docs/images/dashboard.png" alt="Dashboard with health trend chart, severity breakdown and recent reviews"></td>
  </tr>
  <tr>
    <td align="center"><b>Review detail:</b> every fix as a diff, next to the code.</td>
    <td align="center"><b>Dashboard:</b> health trend, open issues and what's auto-fixable.</td>
  </tr>
</table>

## Quick start

You need **Python 3.9 or newer**. Nothing else.

```bash
git clone https://github.com/aryansirangi10/codemind-ai.git
cd codemind-ai/codemind-ai
./run.sh
```

Open **http://localhost:8123** and sign in with the demo account **`dev@codemind.ai` / `password123`**, which comes with sample reviews, or create your own. Press <kbd>?</kbd> in the app for keyboard shortcuts.

The first run creates a virtual environment in `backend/.venv` and installs dependencies. After that the app starts in about a second. It serves both the API and the web app on one port.

> [!IMPORTANT]
> **Keep that terminal open.** The app only runs while `./run.sh` is running. If your browser says *"localhost refused to connect"*, the server isn't running: start `./run.sh` again.

| Command | What it does |
| --- | --- |
| `./run.sh` | Start the app on port 8123 |
| `PORT=9000 ./run.sh` | Use another port |
| `./run.sh --test` | Run the test suite |

<details>
<summary><b>Docker (with PostgreSQL)</b></summary>

```bash
SECRET_KEY=$(python3 -c "import secrets; print(secrets.token_urlsafe(48))") docker compose up --build
```

Then open http://localhost:8123.
</details>

<details>
<summary><b>Manual setup</b></summary>

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8123
```
</details>

## Command line and CI

```console
$ ./codemind scan src/
src/db.py
     3  high      SEC005  Hardcoded secret: 'API_KEY' is assigned a literal secret (abc************). It is exposed to anyone who can read this code.  [auto-fix]
     8  critical  SEC002  SQL injection: c.execute() executes a string built from runtime values. An attacker can inject SQL through the interpolated values.  [auto-fix]
     9  critical  SEC001  Dynamic code execution: eval() executes a runtime string as Python code.  [auto-fix]

Health 45/100 (grade F)  ·  1 files, 6 lines  ·  2 critical, 1 high
3 issue(s) can be fixed automatically: re-run with --fix

$ ./codemind scan src/ --fix
fixed 3 issue(s) in src/db.py
Applied 3 automatic fix(es).
Health 98/100 (grade A)  ·  1 files, 8 lines  ·  no issues
```

| Command | Purpose |
| --- | --- |
| `./codemind scan src/` | Report on a file or folder (exits with code 1 if anything high or critical is found) |
| `./codemind scan src/ --fix` | Apply every safe auto-fix in place |
| `./codemind scan . --fail-on critical` | Only fail the build on critical issues (`never` to always pass) |
| `./codemind scan . --format sarif -o codemind.sarif` | SARIF for GitHub code scanning (also `--format json`) |
| `./codemind rules` | List the rule catalog |

To silence a finding you've reviewed, add a comment on that line: `# codemind: ignore[SEC005]` (or `// …` in JavaScript). `codemind: ignore-file` in the first lines silences a whole file.

The CLI needs no installed packages, so it drops into any pipeline:

```yaml
# GitHub Actions
- name: CodeMind scan
  run: PYTHONPATH=codemind-ai/backend python3 -m app.cli scan src --format sarif -o codemind.sarif --fail-on never
- name: Upload results to code scanning
  uses: github/codeql-action/upload-sarif@v3
  with:
    sarif_file: codemind.sarif
```

## What it checks

| Category | Rules | Auto-fix | Examples |
| --- | :---: | :---: | --- |
| **Security** | 14 | 11 | SQL injection, command injection, hardcoded secrets and leaked API keys, unsafe deserialization, XSS sinks, weak hashes, disabled TLS verification |
| **Reliability** | 10 | 8 | Swallowed exceptions, bare `except`, mutable default arguments, missing HTTP timeouts, `== None`, loose `==` in JavaScript |
| **Performance** | 4 | – | N+1 queries in loops, deeply nested loops, quadratic string building |
| **Maintainability** | 9 | 2 | Cyclomatic complexity, long functions, deep nesting, wildcard imports, leftover `console.log`, `var` |
| **Documentation** | 1 | – | Missing docstrings on public functions and classes |

**Languages:** Python (full syntax-tree analysis), JavaScript, TypeScript, Java, Kotlin, Go, PHP, Ruby, C#, C/C++, Rust and Swift. The in-app **Rule catalog** describes every rule with its CWE, OWASP category and the recommended fix.

## How it works

```mermaid
flowchart LR
    A[Paste, upload or<br>import from GitHub] --> B[Static engine<br>AST + pattern rules]
    B --> C{AI key set?}
    C -- yes --> D[LLM review<br>validated and merged]
    C -- no --> E
    D --> E[Explainable scoring<br>and verified patches]
    E --> F[Review saved:<br>diffs, Fix all, reports]
```

- **Patches are verified.** Each fix rewrites only the exact span of code involved. Python results are re-parsed before a fix is offered, and overlapping fixes are rejected, so a patch can't leave your file broken.
- **The AI is optional.** The static engine always runs. The AI pass only adds findings, and any provider error is recorded without failing the review.
- **Your data is isolated.** Passwords are bcrypt-hashed, sessions use JWTs, and logins are rate-limited. Every database query is scoped to the signed-in user, and tests check that one user can't read another's data.

The full design (rule engine, patch format, scoring formula, frontend modules) is in [**ARCHITECTURE.md**](codemind-ai/docs/ARCHITECTURE.md).

## Configuration

Everything is optional. Copy `backend/.env.example` to `backend/.env` and set what you need.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` / `OPENROUTER_API_KEY` / `GEMINI_API_KEY` | unset | Turn on the AI reviewer (the first key found is used) |
| `AI_PROVIDER`, `AI_MODEL` | auto | Choose the provider or model explicitly |
| `OPENAI_BASE_URL` | OpenAI | Any OpenAI-compatible endpoint |
| `GITHUB_TOKEN` | unset | Raise the GitHub import limit from 60 to 5,000 requests/hour |
| `DATABASE_URL` | SQLite in `backend/data/` | Any SQLAlchemy URL; PostgreSQL is supported |
| `SECRET_KEY` | generated and saved | Key for signing login sessions |
| `SEED_DEMO_DATA` | `true` | Create the demo account and sample reviews |

## API

Interactive documentation is served at **http://localhost:8123/docs**. Every endpoint is under `/api/v1`.

<details>
<summary><b>Endpoint reference</b></summary>

| Method | Endpoint | Sign-in | Description |
| --- | --- | :---: | --- |
| `GET` | `/health` | | Status, version, database and AI provider |
| `GET` | `/rules` | | Rule catalog, with auto-fix flags |
| `POST` | `/analyze` | | Analyze one snippet without saving it |
| `POST` | `/fix` | | Apply chosen patches, or every safe fix; returns the before and after scores |
| `POST` | `/auth/register`, `/auth/login` | | Create an account or sign in (returns a token) |
| `GET` `PATCH` | `/auth/me` | ✓ | Profile and password |
| `GET` `POST` `PATCH` `DELETE` | `/projects[/{id}]` | ✓ | Projects, with health stats |
| `POST` | `/reviews` | ✓ | Review up to 25 files |
| `GET` | `/reviews?q=&project_id=&grade=` | ✓ | Search and filter reviews |
| `GET` `DELETE` | `/reviews/{id}` | ✓ | A review with its files, findings and patches |
| `PATCH` | `/reviews/{id}/findings/{fid}` | ✓ | Mark a finding open, resolved or ignored |
| `GET` | `/reviews/{id}/report.md` · `.html` · `.sarif` | ✓ | Download a report |
| `POST` | `/import/github` | ✓ | Load source files from a public GitHub repository |
| `GET` | `/insights/overview` | ✓ | Dashboard data and the score trend |
| `GET` `POST` `DELETE` | `/assistant/messages` | ✓ | Conversation with the review assistant |

```bash
curl -s localhost:8123/api/v1/fix -H 'Content-Type: application/json' \
  -d '{"code": "TOKEN = \"abcdef123456\"\nx = eval(y)\n", "file_name": "app.py"}'
```
</details>

## Project structure

<details>
<summary><b>Show the folder layout</b></summary>

```
codemind-ai/
├── run.sh                  # one-command launcher (creates and repairs the environment)
├── codemind                # command-line scanner
├── docker-compose.yml      # app + PostgreSQL
├── backend/
│   ├── app/
│   │   ├── analysis/       # the engine: rules, Python AST checks, pattern rules, patches, scoring
│   │   ├── services/       # reviews, AI providers, GitHub import, reports, SARIF, assistant
│   │   ├── api/            # HTTP routes
│   │   ├── cli.py          # CLI (standard library only)
│   │   └── main.py         # FastAPI app: serves the API and the web app
│   └── tests/              # 65 tests
├── frontend/               # web app: plain JavaScript modules, no build step
│   ├── css/
│   └── js/
└── docs/
    ├── ARCHITECTURE.md
    └── images/
```
</details>

## Testing

```bash
./run.sh --test
```

The 65 tests cover:
- rule precision, including cases that must **not** be flagged
- every auto-fix patch, including non-ASCII lines and overlapping fixes
- sign-in, rate limiting and cross-user data isolation
- the AI layer, against a simulated provider
- the GitHub importer, against a simulated GitHub
- the CLI's exit codes, SARIF output and `--fix`

pytest is installed inside `backend/.venv`, so a bare `pytest` command won't find it. Use `./run.sh --test` or `backend/.venv/bin/python -m pytest`. In VS Code, the included settings make the Testing panel find the tests automatically.

## License

MIT
