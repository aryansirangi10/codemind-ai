# Architecture

CodeMind AI is one FastAPI process. It serves a JSON API under `/api/v1` and the single-page frontend at `/`. Running both on one origin removes the CORS and port-mismatch problems of the previous version, and makes the app one `./run.sh` away.

```
Browser (ES-module SPA, hash router)
   │  fetch /api/v1/...  (JWT bearer)
   ▼
FastAPI  ──►  api/*.py routes  ──►  services/review_service.py
                                       │
                         ┌─────────────┴──────────────┐
                         ▼                            ▼
               analysis/ (static engine)     services/llm.py (optional)
               always runs, ~1–10 ms         one call, JSON-validated
                         └─────────────┬──────────────┘
                                       ▼
                         scoring.py → SQLAlchemy (SQLite / PostgreSQL)
```

## 1. The analysis engine (`backend/app/analysis/`)

| File | Responsibility |
| --- | --- |
| `rules.py` | The catalog: 38 `Rule`s with id, category, default severity, CWE, OWASP, description and remediation. Every finding references a rule, so it is always explainable. |
| `python_rules.py` | An `ast.NodeVisitor` for Python. It tracks loop depth, function scope, `with` blocks, imports and SQL-tainted variables. |
| `pattern_rules.py` | Line rules for every language plus a brace-aware structure scanner for C-style languages (functions, complexity, nesting, N+1 loops, empty `catch`). |
| `scoring.py` | Turns findings and metrics into category scores, an overall score and a grade. |
| `engine.py` | Runs the analyzers per file, deduplicates and sorts findings, and builds stats and the written summary. |

### Why the Python checks are precise

Pattern matching on text produces false positives, for example flagging a parameterized query because the line contains `SELECT` and `+`. The Python analyzer works on the syntax tree instead:

- **SQL injection (`SEC002`).** It flags `execute()`/`executemany()`/`raw()`/`text()` only when the first argument is an f-string, a `+` concatenation, `%` formatting or `.format()`, or a variable that was assigned such a string earlier (taint tracking through `sql_vars`).
- **Auto-fix.** `_parameterize()` walks the concatenation or f-string parts, strips the quotes around each interpolated value, replaces it with a placeholder and collects the expressions. The placeholder is `?` when `sqlite3` is imported and `%s` otherwise. Result:
  ```python
  cursor.execute("SELECT * FROM users WHERE name = '" + name + "'")
  # becomes
  cursor.execute("SELECT * FROM users WHERE name = ?", (name,))
  ```
  JavaScript gets the same treatment with `$1, $2` placeholders.
- **Secrets (`SEC005`).** A name heuristic (`password`, `api_key`, `token`…) is combined with exclusions (`_url`, `_field`, `_header`, placeholders, env lookups). Known token formats (AWS, GitHub, Stripe live keys, Slack, Google, OpenAI, private keys) are critical in any language. Secret values are masked in messages and snippets so reports can be shared.
- **Complexity (`MNT001`).** McCabe cyclomatic complexity per function, counting branches, boolean operators and comprehension clauses, and excluding nested functions.

### Scoring

```
category_score = 100 · exp(−(Σ severity_weight / size_factor) / 45)
severity_weight: critical 25, high 12, medium 5, low 2, info 0.5
size_factor     = max(1, sqrt(code_lines / 400))     # bigger codebases aren't punished for size alone
documentation   = 20 + 80 · (0.7 · docstring_coverage + 0.3 · comment_ratio_score)
overall         = 0.35·security + 0.25·reliability + 0.15·performance + 0.15·maintainability + 0.10·documentation
gates           : any critical → overall ≤ 45 (F); any high → overall ≤ 74 (C)
```

The exponential curve gives diminishing penalties: score never goes negative, and the 10th low-severity issue costs less than the 1st. The gates encode a product rule: code with a critical vulnerability cannot get a passing grade, however clean the rest is. Each applied gate adds a sentence to `score_notes`, which the UI shows.

## 2. The optional AI layer (`services/llm.py`)

- **Providers.** OpenAI-compatible (`OPENAI_BASE_URL`), OpenRouter and Gemini, selected from whichever key is set. Each has a configurable model.
- **One call per review.** The old version made five sequential calls. The prompt contains the code with line numbers (so the model can cite real lines) and the static findings (so it doesn't repeat them).
- **Defensive parsing.** JSON mode is requested and fenced output is tolerated. Categories are mapped through aliases (`bug` → `reliability`), severities are validated, line numbers are clamped to the file, and empty items are dropped. AI findings are tagged `source: "ai"` and `confidence: "medium"`.
- **Failure isolation.** Any provider error (timeout, HTTP 401, bad JSON) is recorded in `review.ai_error`, and the review completes with static results. The AI layer can never break a review.

## 3. Backend

- **Auth.** bcrypt password hashes and HS256 JWTs with a `typ` claim. There are no hardcoded bypass tokens. Login and register are rate limited per IP, and `SECRET_KEY` is generated and persisted when it isn't provided.
- **Isolation.** Every query joins through `Project.owner_id == current_user.id`. A test (`test_users_cannot_see_each_others_data`) checks that another user gets a 404 on read, report, delete, triage and review-into-project.
- **Limits.** 25 files, 300 KB per file and 1.5 MB per review, unique paths, and no `..` in paths.
- **Blocking work.** Analysis and the LLM call run in a threadpool (`run_in_threadpool`) so the event loop stays responsive.
- **Migrations.** `db.init_db()` creates tables, then adds any new nullable columns with `ALTER TABLE`. This lets existing SQLite files upgrade in place. Use Alembic if the schema needs destructive changes.
- **Timestamps.** Stored as UTC and always serialized with a `Z` suffix, so browsers convert them to local time correctly.

## 4. Frontend (`frontend/`)

No framework and no build step: native ES modules served as static files, with `Cache-Control: no-cache` so updates are never stale.

| Module | Role |
| --- | --- |
| `js/router.js` | Hash router with `:params`, query strings, auth and guest guards, and per-view teardown functions |
| `js/api.js` | Fetch wrapper: same-origin base URL, per-call timeouts (120 s for reviews), JSON error extraction, global 401 → sign-out |
| `js/store.js` | Session, preferences (theme, motion, studio draft) and a tiny event bus |
| `js/ui/editor.js` | Code editor: a native `<textarea>` (so undo, IME and accessibility work) layered over a syntax-highlighted `<pre>`, plus gutter markers, severity line bands, smart indent and a scan-beam animation |
| `js/ui/highlight.js` | Single-pass tokenizer for 15 languages, including multi-line strings and comments |
| `js/ui/results.js` | Score ring, category meters, and the filterable, expandable finding list with copy-fix and triage |
| `js/ui/charts.js` | SVG trend chart (crosshair, keyboard navigation, table view) and labelled severity bars |
| `js/ui/motion.js` | Scroll reveal, count-up, magnetic buttons, 3D tilt, typewriter, word-split and text scramble |
| `js/views/*` | One module per page: landing, auth, dashboard, studio, reviews, review detail, projects, assistant, rules, settings |

**Security.** Every API value passes through `esc()` before reaching `innerHTML`. The Markdown renderer escapes first and formats second, and chart tooltips use `textContent`.

**Motion.** All animation respects `prefers-reduced-motion` and the in-app Motion setting, which falls back to the final state.

## 5. Tests (`backend/tests/`)

- `test_analysis.py`: rule precision, including negative cases (parameterized SQL, literal `innerHTML` and secret-like names must *not* be flagged), plus auto-fix output and scoring gates.
- `test_api.py`: auth, bypass rejection, rate limiting, review lifecycle, validation and limits, cross-user isolation, reports, insights and the assistant.
- `test_ai_layer.py`: a mocked provider checks validation, merging and failure fallback.
