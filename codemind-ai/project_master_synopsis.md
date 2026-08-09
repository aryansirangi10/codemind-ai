# CodeMind AI — Master Technical Abstract & System Structure

---

## 1. Executive Working Abstract

**CodeMind AI** is an enterprise-grade AI Engineering Intelligence and Code Quality Platform designed to automate code reviews, security vulnerability detection, and software health monitoring.

### Core Problem Solved
Traditional static linters rely on rigid rules without contextual awareness, while standard LLM code reviewers suffer from hallucinations and lack structural guarantee. CodeMind AI solves this by deploying a **Hybrid Deterministic-AI Pipeline**:

1. **Deterministic Layer**: Uses Python Abstract Syntax Tree (AST) parsing and OWASP security scanners to guarantee zero-false-positive detection of structural flaws (e.g., SQL Injection concatenation CWE-89, hardcoded secret tokens CWE-798, bare generic exception swallowing CWE-397).
2. **AI Specialist & Consensus Layer**: Runs specialized AI agents (Security Agent, Quality Agent) alongside a consensus **Supervisor Agent** that synthesizes static findings with local Retrieval-Augmented Generation (RAG) context to produce actionable, single-click diff patches.
3. **Clean Architecture Engine**: Built on framework-agnostic Domain-Driven Design (DDD) with a native ES Modules Single-Page Application (SPA) frontend, delivering Apple-grade visual craftsmanship and Linear-grade interaction density.

---

## 2. Complete Folder & File Structure Tree

```
codemind-ai/
├── run.sh                          # Unified macOS developer startup launcher
├── README.md                       # Main project documentation & quickstart
├── backend_synopsis.md             # Backend architecture specification
├── frontend_synopsis.md            # Frontend architecture specification
├── interview_preparation_guide.md  # Technical interview cheat sheet & Q&A
├── project_master_synopsis.md      # Master technical abstract & system structure
│
├── backend/                        # Clean Architecture FastAPI Engine
│   ├── codemind.db                 # Local SQLite database instance
│   ├── app/
│   │   ├── main.py                 # FastAPI ASGI entrypoint, table creation & mock seeder
│   │   │
│   │   ├── core/                   # Core Framework & Security
│   │   │   ├── settings.py         # Pydantic BaseSettings environment manager
│   │   │   ├── config.py           # Core configuration re-exports
│   │   │   ├── container.py        # Dependency Injection Container (Wiring Repos & Workflows)
│   │   │   └── security.py         # Passlib bcrypt hashing & PyJWT token generator
│   │   │
│   │   ├── domain/                 # Framework-Agnostic Core Business Logic
│   │   │   ├── models/             # Pure SQLAlchemy Domain Entities
│   │   │   │   ├── user.py         # User entity & password hashing
│   │   │   │   ├── organization.py # Multi-tenant Organization & Member roles
│   │   │   │   ├── project.py      # Project workspace entity
│   │   │   │   ├── repository.py   # Code repository entity
│   │   │   │   ├── review.py       # Code review audit & result entities
│   │   │   │   ├── finding.py      # Structured CWE vulnerability finding entity
│   │   │   │   ├── chat.py         # Semantic repository chat entity
│   │   │   │   └── audit_log.py    # Immutable audit trail event log
│   │   │   │
│   │   │   ├── policies/           # Authorization & workspace access policies
│   │   │   ├── repositories/       # Data Access Persistence Repositories
│   │   │   │   ├── user_repository.py
│   │   │   │   ├── organization_repository.py
│   │   │   │   ├── project_repository.py
│   │   │   │   ├── review_repository.py
│   │   │   │   └── audit_repository.py
│   │   │   │
│   │   │   ├── analyzers/          # Plugin-Based Code Analyzers
│   │   │   │   ├── base.py         # BaseAnalyzer interface & FindingResult schema
│   │   │   │   ├── registry.py     # Decorator-based auto-discovery registry
│   │   │   │   ├── ast/
│   │   │   │   │   └── python_ast.py # Python AST Linter (CWE-89, CWE-397)
│   │   │   │   └── security/
│   │   │   │       └── owasp.py    # OWASP Secret & Key Scanner (CWE-798)
│   │   │   │
│   │   │   └── ai/                 # AI Specialist Agents & Vector Engine
│   │   │       ├── agents/
│   │   │       │   ├── base.py     # BaseAgent abstract interface
│   │   │       │   ├── security.py # Security Agent model
│   │   │       │   └── supervisor.py # Consensus Supervisor Agent
│   │   │       └── rag/            # Semantic TF-IDF code snippet indexer
│   │   │
│   │   ├── application/            # Orchestration & Use Cases
│   │   │   ├── use_cases/
│   │   │   │   └── CreateReview.py # Single-responsibility CreateReviewUseCase
│   │   │   └── workflows/
│   │   │       └── review_pipeline.py # Multi-step ReviewPipeline orchestrator
│   │   │
│   │   ├── infrastructure/         # External Frameworks & Operations
│   │   │   ├── database/           # SQLAlchemy SessionMaker & engine connector
│   │   │   ├── observability/      # Telemetry logger, metrics collector & health check
│   │   │   │   ├── logging.py
│   │   │   │   ├── metrics.py
│   │   │   │   └── health.py
│   │   │   ├── workers/            # Background review worker tasks
│   │   │   ├── reports/            # Markdown, HTML, and JSON compliance generators
│   │   │   └── notifications/      # Webhook & toast event dispatchers
│   │   │
│   │   └── api/                    # Presentation Layer (HTTP / REST)
│   │       ├── router.py           # Centralized APIRouter aggregator
│   │       ├── deps.py             # Dependency Injection providers (get_container_dep, get_current_user)
│   │       └── v1/
│   │           ├── auth.py         # Register / Login / Profile endpoints
│   │           ├── projects.py     # Project CRUD endpoints
│   │           ├── reviews.py      # Code Review execution endpoints
│   │           ├── chat.py         # Repository Chat endpoints
   │   │           └── routes/
   │   │               ├── organizations_routes.py # Workspace organization management
   │   │               └── audit_routes.py         # Compliance audit log endpoints
   │   │
   │   └── tests/
   │       └── run_sample_test_cases.py # Automated test runner (3 security & quality test cases)
   │
   └── frontend/                       # Native ES Modules Single-Page Application
       ├── index.html                  # Main SPA HTML container & typography fonts
       ├── css/                        # Modular Design System
       │   ├── tokens.css              # Layered surface color palette (#111315 / #181A1F / #20242B)
       │   ├── layout.css              # Grid viewports, fixed console layout, workspace scroll pane
       │   ├── typography.css          # Font mappings (Satoshi, Clash Display, Inter, JetBrains Mono)
       │   ├── animations.css          # Keyframe pulses, card lifts, shimmer effects
       │   ├── utilities.css           # Responsive 12-column grid utilities (.grid-cols-12)
       │   └── components.css          # Visual primitives (.glass-panel, .btn-premium, .modal-content)
       │
       └── js/                         # Native ES Modules Application Logic
           ├── app.js                  # Application bootstrap, particle canvas, event binding
           ├── router/
           │   └── router.js           # Client-side hash SPA router (Landing ➔ Auth ➔ Console)
           ├── state/                  # Reactive State Management Stores
           │   ├── userState.js        # User JWT session & profile store
           │   ├── uiState.js          # Active view, console tab, modal state
           │   └── repoState.js        # Selected project, file tree, active editor content
           ├── utils/
           │   ├── eventBus.js         # Decoupled Pub/Sub event dispatcher
           │   └── logger.js           # Console logging helper
           ├── views/                  # View Controllers
           │   ├── landing.js          # Hero terminal animation, features, pricing, FAQ
           │   ├── auth.js             # Authentication modal dialog view
           │   ├── dashboard.js        # Command Center Dashboard (Org health, cards, ticker)
           │   ├── repository.js       # Main repository workspace container
           │   ├── repository/         # Workspace Subtabs
           │   │   ├── overview.js     # Health score, quality metrics, compliance status
           │   │   ├── codeExplorer.js # VS Code style file explorer & Monaco preview
           │   │   ├── reviewPanel.js  # LangGraph AI review graph & Monaco Diff Editor
           │   │   ├── securityPanel.js# Snyk-style 12-column vulnerability grid
           │   │   ├── analyticsPanel.js# Datadog-style SVG trend line & CWE donut charts
           │   │   ├── reportsPanel.js # Markdown/JSON compliance audit export
           │   │   └── settingsPanel.js# Repository configuration settings
           │   ├── team.js             # Team members & permissions list
           │   ├── integrations.js     # External integrations (GitHub, Slack, Jira)
           │   ├── playground.js       # Stripe-inspired API sandbox & code snippet generator
           │   ├── billing.js          # Subscription plans & invoice metrics
           │   ├── logs.js             # Immutable audit log feed
           │   └── settings.js         # Global workspace settings
           └── components/
               ├── navigation/
               │   ├── sidebar.js      # Main sidebar navigation
               │   ├── breadcrumb.js   # Contextual top breadcrumb bar
               │   └── commandCenter.js# Cmd+K Command Palette search modal
               ├── widgets/
               │   └── toast.js        # Toast alert notifications
               └── dialogs/
                   └── newProjectModal.js # Import repository modal dialog
```

---

## 3. End-to-End System Execution Flow

```
[ User Code Submission / Repository Event ]
                   │
                   ▼
┌─────────────────────────────────────────────────────────────┐
│ 1. API Presentation Layer (`backend/app/api/v1/reviews.py`)  │
│    - Validates Bearer JWT via `get_current_user`            │
│    - Resolves Dependency Container via `get_container_dep`   │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 2. Use Case Execution (`CreateReviewUseCase.execute`)       │
│    - Verifies Project & Organization authorization          │
│    - Delegates code payload to `ReviewPipeline`             │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 3. Plugin Analyzer Discovery (`AnalyzerRegistry.run_all`)   │
│    - Executes `PythonASTAnalyzer` (CWE-89, CWE-397)        │
│    - Executes `OWASPSecurityAnalyzer` (CWE-798 Secrets)     │
│    - Returns standardized `FindingResult` objects          │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 4. Multi-Agent AI Consensus (`ReviewPipeline.execute`)      │
│    - SecurityAgent evaluates finding severity with RAG      │
│    - SupervisorAgent synthesizes final score & diff patch   │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 5. Persistence & Audit Logging (`ReviewRepository`)         │
│    - Saves Review record & Finding entities into SQLite/DB  │
│    - Appends immutable entry to `AuditRepository`           │
└──────────────────────────────┬──────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────┐
│ 6. Reactive UI Render (`frontend/js/views/repository/`)      │
│    - Updates Command Center metrics & health scores         │
│    - Renders side-by-side patch in Monaco Diff Editor       │
└──────────────────────────────┴──────────────────────────────┘
```

---

## 4. Technology Stack Matrix

| Layer | Component | Technology / Standard |
| :--- | :--- | :--- |
| **Frontend Base** | Single-Page Application | Native Vanilla ES Modules (Zero Build Step) |
| **Frontend Styling** | Design System Tokens | Modular Vanilla CSS3 (`tokens.css`, `layout.css`, `components.css`) |
| **Typography** | Font Stack | `Clash Display` (Logo), `Satoshi` (Headings), `Inter` (Body), `JetBrains Mono` (Code) |
| **Code Editor** | Diff & Syntax View | Microsoft Monaco Editor (CDN Lazy-Loaded) |
| **State Management** | Store Architecture | Reactive Stores (`userState`, `repoState`, `uiState`) & Pub/Sub `eventBus` |
| **Backend Engine** | ASGI Web Server | Python 3.9+, FastAPI, Uvicorn |
| **Architecture** | Pattern | Clean Architecture (Domain, Application, Infrastructure, API Presentation) |
| **Database ORM** | Data Persistence | SQLAlchemy 2.0+ with SQLite / PostgreSQL dialect support |
| **Dependency Injection**| IoC Container | Custom `Container` (`app/core/container.py`) + FastAPI `Depends()` |
| **Static Analyzers** | Linter System | Abstract `BaseAnalyzer` + Decorator-based `AnalyzerRegistry` |
| **Static AST Scanner** | Python Linters | Python `ast` module parsing CWE-89, CWE-397, CWE-798 |
| **Security & Auth** | Cryptography | Passlib `bcrypt` password hashing & PyJWT Bearer Tokens |
| **Observability** | Telemetry | Custom Stream Logger, Metrics Collector & Health Diagnostics |
