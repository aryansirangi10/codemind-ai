"""FastAPI application: API under /api/v1 and the single-page frontend at /."""
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import assistant, auth, imports, insights, projects, reviews, system
from app.config import APP_VERSION, settings
from app.db import SessionLocal, init_db

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-7s %(name)s: %(message)s")
log = logging.getLogger("codemind")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    if settings.SEED_DEMO_DATA:
        from app.seed import seed_demo

        with SessionLocal() as db:
            try:
                seed_demo(db)
            except Exception:
                db.rollback()
                log.exception("Demo seeding failed; continuing without demo data")
    from app.services import llm

    ai = llm.status()
    log.info("CodeMind AI %s ready. AI layer: %s", APP_VERSION,
             f"{ai['provider']} ({ai['model']})" if ai["enabled"] else "off (static analysis only)")
    yield


app = FastAPI(title=settings.PROJECT_NAME, version=APP_VERSION, lifespan=lifespan,
              openapi_url=f"{settings.API_V1_STR}/openapi.json", docs_url="/docs", redoc_url=None)

app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(CORSMiddleware, allow_origins=settings.BACKEND_CORS_ORIGINS, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    if not request.url.path.startswith(settings.API_V1_STR):
        # Always revalidate static assets so a code update never leaves the browser on stale JS.
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(_request: Request, exc: RequestValidationError):
    errors = exc.errors()
    first = errors[0] if errors else {}
    field = ".".join(str(p) for p in first.get("loc", []) if p not in ("body", "query", "path"))
    message = first.get("msg", "Invalid request").replace("Value error, ", "")
    return JSONResponse(status_code=422, content={"detail": f"{field}: {message}" if field else message,
                                                  "errors": [{"loc": e.get("loc"), "msg": e.get("msg")} for e in errors]})


api = APIRouter(prefix=settings.API_V1_STR)
api.include_router(system.router, tags=["system"])
api.include_router(auth.router, prefix="/auth", tags=["auth"])
api.include_router(projects.router, prefix="/projects", tags=["projects"])
api.include_router(reviews.router, prefix="/reviews", tags=["reviews"])
api.include_router(insights.router, prefix="/insights", tags=["insights"])
api.include_router(assistant.router, prefix="/assistant", tags=["assistant"])
api.include_router(imports.router, prefix="/import", tags=["import"])
app.include_router(api)

frontend = Path(settings.FRONTEND_DIR)
if settings.SERVE_FRONTEND and (frontend / "index.html").exists():
    app.mount("/", StaticFiles(directory=str(frontend), html=True), name="frontend")
else:
    @app.get("/", include_in_schema=False)
    def root():
        return {"name": settings.PROJECT_NAME, "version": APP_VERSION, "docs": "/docs"}
