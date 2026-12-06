# CodeMind AI: Interview Preparation Guide

How to explain CodeMind AI to interviewers and tech leads. Every claim below is true of the current code, so you can open the file and show it.

---

## 1. The 30-second pitch

> "CodeMind AI is a code review tool that finds security, reliability and performance problems in milliseconds and fixes most of them in one click. The core is a deterministic engine: a Python AST analyzer plus pattern rules for 12 other languages, 38 rules mapped to CWE and OWASP. Twenty-one rules generate machine-applicable patches from the syntax tree, for example turning SQL injection into a parameterized query, and every patch is re-parsed before it's offered so it can't break the file. The same engine runs as a dependency-free CLI with SARIF output for CI. An optional LLM pass adds logic-level findings, but the static results never depend on it. It's FastAPI with a dependency-free JavaScript frontend, and it has 65 tests, including cross-user data isolation."

---

## 2. Two-minute architecture walkthrough

**"Walk me through the architecture."**

1. **One process, one port.** FastAPI serves the JSON API under `/api/v1` and the static single-page app at `/`. No CORS setup, no port mismatches, and the whole thing starts with `./run.sh`.
2. **Analysis engine (`backend/app/analysis/`).** `rules.py` is the catalog. Each rule has an id, category, default severity, CWE, OWASP, description and remediation. `python_rules.py` is an `ast.NodeVisitor`; `pattern_rules.py` handles everything else with line rules and a brace-aware scanner; `scoring.py` turns findings into scores.
3. **Review service.** It validates limits, runs the engine, optionally calls the LLM, merges results, rescores and persists everything (files, findings, stats) in one transaction.
4. **Optional AI layer (`services/llm.py`).** One provider-agnostic call (OpenAI-compatible, OpenRouter or Gemini). The output is schema-validated, and any failure is recorded and falls back to static results.
5. **Frontend.** Native ES modules with no build step: a hash router with auth guards, an API client with timeouts and global 401 handling, and a custom code editor (a textarea over a highlighted `<pre>`) with gutter markers for findings.

---

## 3. Resume bullet points

```markdown
- Built CodeMind AI, a code review platform (Python, FastAPI, SQLAlchemy, vanilla JS) that detects 38 classes of
  security, reliability and performance issues across 12+ languages and generates paste-ready fixes.
- Implemented an AST-based Python analyzer with SQL taint tracking that auto-rewrites injectable queries into
  parameterized form (sqlite3 / psycopg / node-postgres placeholders), with negative tests guarding false positives.
- Designed an explainable scoring model (5 weighted categories, exponential diminishing penalties, severity gates)
  and an optional LLM review layer with schema validation and graceful fallback.
- Built a dependency-free ES-module SPA with a custom syntax-highlighting editor, SVG charts, command palette and
  accessible motion design; 65 backend tests cover auth, rate limiting and cross-tenant isolation.
- Built verified one-click auto-fix (AST-span patches, conflict detection, parse validation, multi-pass application)
  and a stdlib-only CLI with SARIF output and CI exit codes; added GitHub repository import with host lock-down.
```

---

## 4. Likely questions and strong answers

### Q1. "How do you avoid false positives?"
> "The Python checks run on the syntax tree, not on text. For SQL injection I only flag `execute()`-style calls whose first argument is an f-string, a `+` concatenation, `%` formatting, `.format()`, or a variable that was assigned one of those earlier. A parameterized query with a literal string never matches. I also wrote negative tests: parameterized SQL, `innerHTML` assigned a literal, and names like `PASSWORD_FIELD` or `TOKEN_URL` must not be flagged."
*Show:* `backend/tests/test_analysis.py`, `_is_dynamic_sql` in `python_rules.py`.

### Q2. "How does the auto-fix for SQL injection work?"
> "`_parameterize()` flattens the concatenation or f-string into parts. Literal parts are kept, with the quote that wrapped each value stripped; each expression becomes a placeholder and is collected into a params tuple. The placeholder style depends on the driver: `?` if `sqlite3` is imported, `%s` otherwise, `$1, $2` for JavaScript. If the SQL was built in a variable first, the taint map stores the original expression, so I can still generate the fix at the `execute()` call."

### Q3. "Explain the scoring."
> "Each category starts at 100 and decays exponentially with the sum of severity weights: `100·exp(−penalty/45)`. That gives diminishing returns, so the score never goes negative and ten low issues don't equal a critical one. Penalties are scaled by the square root of code size so large files aren't punished just for being large. The overall score is weighted (security 35%, reliability 25%…), and there are gates: any critical caps it at 45, an F. That's a product decision: code with an injection hole shouldn't pass however clean the rest is. Every gate writes a human-readable note."

### Q4. "How do you use the LLM without trusting it blindly?"
> "It's strictly additive. The prompt includes numbered code lines so the model cites real lines, plus the static findings so it doesn't repeat them. I parse JSON defensively, map category aliases, validate severities, clamp line numbers into the file and drop malformed items. AI findings are tagged `source: ai` with medium confidence. If the provider times out or errors, the review still succeeds and records `ai_error`. The tests mock the provider to cover both paths."

### Q5. "How is user data isolated?"
> "Every query goes through `Project.owner_id == current_user.id`. I have a test where a second user tries to read, download a report for, triage, delete, or review into another user's project, and every one returns 404, not 403, so resource existence doesn't leak. JWTs are HS256 with a type claim, passwords are bcrypt, and login is rate limited per IP. The previous version had a hardcoded demo token that bypassed auth; removing it was the first fix, and there's a regression test for it."

### Q6. "Why vanilla JS instead of React?"
> "The UI is a set of independent pages with little shared state, so a framework would mostly add a build step. I kept it disciplined instead: a hash router with teardown hooks so pages clean up listeners and animation loops, one `api.js` with timeouts and 401 handling, and an `esc()` helper that every API value goes through before `innerHTML`, so there's no XSS from code snippets. If the app grew collaborative real-time features, I'd move to a component framework."

### Q7. "How does the code editor work?"
> "It's a native `<textarea>` with transparent text layered exactly over a syntax-highlighted `<pre>`. Using the real textarea means undo, IME, selection and screen readers all work for free. Highlighting runs one tokenizer pass per animation frame. The gutter shows severity markers, and findings render as colored line bands. Clicking a finding scrolls to and flashes the line. I compute caret visibility myself because the textarea is sized to its content."

### Q8. "How would you scale it to 100k reviews a day?"
> "Static analysis is CPU-bound but fast (milliseconds per file), so first move review execution into a worker queue (e.g. arq or Celery) and return a review id immediately, with the UI polling or listening on SSE. Use PostgreSQL with connection pooling; the compose file already runs Postgres. Cache results by content hash, because unchanged files don't need re-analysis. Rate-limit and budget the LLM layer separately, since it dominates cost and latency."

### Q9. "What was the hardest problem?"
> "Precision in the analyzers. A regex that flags `SELECT` plus `+` is easy, but it's wrong too often, and developers stop trusting a tool after a few false positives. Moving Python to AST analysis with taint tracking, then writing negative tests for each rule, is what made the results trustworthy. A close second was regex backtracking: my XSS rule flagged `innerHTML = "<b>static</b>"` because `\s*` backtracked around a negative lookahead. A test caught it."

### Q10. "What would you do differently?"
> "The first version had a layered DDD structure that the routes never actually used, plus mock 'AI' text when no key was configured. I rebuilt it around what the product needs: a precise engine, honest labeling of what is static and what is AI, and tests. Next I'd add Alembic for destructive migrations and a GitHub App that comments on pull requests."

### Q11. "How do you make sure an automatic fix can't break someone's code?"
> "Three layers. First, patches are generated from exact AST spans, not regex replacement on text, so only the vulnerable expression changes. I also convert AST byte offsets to character offsets, because otherwise a line with an accented character gets patched in the wrong place; there's a test for that. Second, every Python patch is applied and re-parsed with `ast.parse` before it's offered. If the result doesn't parse, the fix silently disappears instead of shipping a broken file. Third, when several fixes are applied at once, overlapping edits are rejected, edits are applied bottom-up so line numbers stay valid, and the combined result is re-parsed again. In the UI, 'Apply' is refused if you've edited the code since the review, because line numbers would no longer match, and Undo is only offered while the code is exactly as the fix left it."

### Q12. "Tell me about a bug you found in your own code."
> "Browser testing caught one. After applying a single fix and then 'Fix all', the newest Undo notification closed after 1.5 seconds. It appeared under the cursor, the results re-rendered, and that layout shift fired a mouseleave. The older Undo stayed visible, and clicking it would have restored code from before the later fixes, silently discarding them. I fixed the timing, made each new fix dismiss the previous Undo, and made Undo refuse to run if the code had changed since the fix."

---

## 5. Cheat sheet

| Concept | Where to point |
| :--- | :--- |
| Rule catalog (CWE/OWASP) | `backend/app/analysis/rules.py` |
| Python AST analyzer + SQL auto-fix | `backend/app/analysis/python_rules.py` (`_parameterize`, `_check_sql_call`) |
| Multi-language rules, JS fix | `backend/app/analysis/pattern_rules.py` (`_js_parameterize`) |
| Scoring model | `backend/app/analysis/scoring.py` |
| AI layer + validation | `backend/app/services/llm.py` |
| Review orchestration | `backend/app/services/review_service.py` |
| Auth, JWT, rate limiting | `backend/app/security.py`, `backend/app/deps.py` |
| Auto-fix engine (apply, conflicts, validation) | `backend/app/analysis/fixes.py`, `fix_all` in `engine.py` |
| CLI + SARIF | `backend/app/cli.py`, `backend/app/services/sarif.py` |
| GitHub import (host lock-down) | `backend/app/services/github.py` |
| Tests (65) | `backend/tests/` |
| Editor | `frontend/js/ui/editor.js` |
| Router / API client | `frontend/js/router.js`, `frontend/js/api.js` |
| Architecture write-up | `docs/ARCHITECTURE.md` |
