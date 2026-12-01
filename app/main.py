from pathlib import Path
import logging
from urllib.parse import urlsplit
from alembic.config import Config as AlembicConfig
from alembic.script import ScriptDirectory
from fastapi import FastAPI, Request, HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, HTMLResponse, RedirectResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from app.config import settings
from app.database import engine
from app.routes import api, smart, web
from app.routes.common import templates
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

logger = logging.getLogger("smart_library")
_alembic_config = AlembicConfig(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
_schema_head = ScriptDirectory.from_config(_alembic_config).get_current_head()
Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
app = FastAPI(title="SMART LIBRARY", version="1.0.0", description="Beyond Books. Beyond Boundaries. An intelligent digital library for students and library staff.")
app.mount("/static", StaticFiles(directory="app/static"), name="static")
app.include_router(web.router)
app.include_router(api.router)
app.include_router(smart.router)

@app.get("/service-worker.js", include_in_schema=False)
def service_worker():
    return FileResponse(Path(__file__).resolve().parent / "static" / "service-worker.js",
                        media_type="application/javascript",
                        headers={"Service-Worker-Allowed": "/", "Cache-Control": "no-cache"})

def _same_origin(supplied: str | None, request: Request) -> bool:
    """Accept the configured public origin as well as the ASGI request origin.

    A TLS-terminating reverse proxy can make ``request.base_url`` an internal HTTP
    URL, so ``PUBLIC_BASE_URL`` is the authoritative browser origin when set.
    """
    if not supplied:
        return False
    try:
        actual = urlsplit(supplied)
    except ValueError:
        return False
    if actual.scheme not in {"http", "https"} or not actual.netloc:
        return False
    expected = urlsplit(str(request.base_url))
    public = urlsplit(settings.public_base_url)
    return (actual.scheme, actual.netloc) in {
        (expected.scheme, expected.netloc),
        (public.scheme, public.netloc),
    }


@app.middleware("http")
async def protect_cookie_mutations(request: Request, call_next):
    is_mutation = request.method in {"POST", "PUT", "PATCH", "DELETE"}
    is_auth_submission = request.url.path in {"/login", "/api/auth/token"}
    response = None
    if is_mutation and (request.cookies.get("lms_token") or is_auth_submission):
        supplied = request.headers.get("origin") or request.headers.get("referer")
        if not _same_origin(supplied, request):
            response = JSONResponse({"detail": "Same-origin request required"}, status_code=403)
    if response is None:
        response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.cookies.get("lms_token") or request.headers.get("Authorization"):
        response.headers.setdefault("Cache-Control", "private, no-store")
    if request.url.path in {"/login", "/api/auth/token"}:
        response.headers["Cache-Control"] = "no-store"
        response.headers["Pragma"] = "no-cache"
    return response

@app.get("/health")
def health():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
            revision = connection.execute(text("SELECT version_num FROM alembic_version")).scalar_one_or_none()
        if revision != _schema_head:
            return JSONResponse({"status": "unavailable", "detail": "Database schema is missing or behind the application. Apply migrations before serving traffic."}, status_code=503)
        return {"status": "ok", "database": "connected", "schema_revision": revision}
    except SQLAlchemyError:
        return JSONResponse({"status": "unavailable", "detail": "Database is unavailable or migrations are missing."}, status_code=503)

@app.exception_handler(404)
async def not_found(request: Request, exc):
    if request.url.path.startswith("/api/") or request.url.path == "/health":
        return JSONResponse({"detail": "Not found"}, status_code=404)
    return HTMLResponse(Jinja2Templates(directory="app/templates").get_template("404.html").render(request=request), status_code=404)

@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    if exc.status_code == 303:
        return RedirectResponse(exc.headers.get("Location", "/login"), status_code=303)
    if request.url.path.startswith("/api/"):
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code, headers=exc.headers)
    return HTMLResponse(templates.get_template("error.html").render(
        request=request, status_code=exc.status_code, message=exc.detail
    ), status_code=exc.status_code, headers=exc.headers)

@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    message = "Please check the submitted fields and try again."
    if request.url.path.startswith("/api/"):
        return JSONResponse({"detail": jsonable_encoder(exc.errors())}, status_code=422)
    return HTMLResponse(templates.get_template("error.html").render(
        request=request, status_code=422, message=message
    ), status_code=422)

@app.exception_handler(Exception)
async def unexpected_error(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    if request.url.path.startswith("/api/"):
        return JSONResponse({"detail": "An unexpected error occurred."}, status_code=500)
    return HTMLResponse(templates.get_template("error.html").render(
        request=request, status_code=500, message="Please try again. If the issue continues, contact your library administrator."
    ), status_code=500)
