from contextlib import asynccontextmanager
import os
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import models  # noqa: F401
from app.core.config import settings
from app.database.connection import Base, engine
from app.routes import (
    announcements as announcements_routes,
    assets as assets_routes,
    attendance as attendance_routes,
    auth,
    budgets as budgets_routes,
    contributions,
    dept_finance as dept_finance_routes,
    directory,
    expenses as expenses_routes,
    exports,
    members,
    platform as platform_routes,
    portal,
    push as push_routes,
    reports,
    welfare as welfare_routes,
)

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
CSRF_EXEMPT_PATHS = {
    "/api/health",
    "/api/auth/login",
    "/api/auth/2fa/login-verify",
    "/api/auth/passkey/login/options",
    "/api/auth/passkey/login/verify",
    "/api/auth/signup",
    "/api/auth/member-signup",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    "/api/auth/accept-invite",
}


def _get_allowed_origins() -> list[str]:
    if os.getenv("ALLOWED_ORIGINS"):
        raw_origins = os.getenv("ALLOWED_ORIGINS", "")
        origins = [
            origin.strip().rstrip("/")
            for origin in raw_origins.split(",")
            if origin.strip()
        ]
        return origins or ["http://localhost:5173", "http://127.0.0.1:5173"]
    return settings.allowed_origins_list


def _extract_request_origin(request: Request) -> str | None:
    origin = request.headers.get("origin")
    if origin:
        return origin.strip().rstrip("/")
    referer = request.headers.get("referer")
    if referer:
        parsed = urlparse(referer)
        if parsed.scheme and parsed.netloc:
            return f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
    return None


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


allowed_origins = _get_allowed_origins()
enable_docs = (
    os.getenv("ENABLE_DOCS", str(settings.ENABLE_DOCS)).strip().lower()
    in ("1", "true", "yes")
)

app = FastAPI(
    title="VineYard Church Management API",
    lifespan=lifespan,
    docs_url="/docs" if enable_docs else None,
    redoc_url="/redoc" if enable_docs else None,
    openapi_url="/openapi.json" if enable_docs else None,
)


@app.middleware("http")
async def security_and_origin_middleware(request: Request, call_next):
    path = request.url.path
    enforce_origin = (
        os.getenv(
            "ENFORCE_COOKIE_ORIGIN_CHECK",
            str(settings.ENFORCE_COOKIE_ORIGIN_CHECK),
        )
        .strip()
        .lower()
        in ("1", "true", "yes")
    )

    if (
        enforce_origin
        and request.method.upper() not in SAFE_METHODS
        and path not in CSRF_EXEMPT_PATHS
        and request.cookies
    ):
        req_origin = _extract_request_origin(request)
        if not req_origin or req_origin not in allowed_origins:
            return JSONResponse(
                status_code=403,
                content={"detail": "Origin check failed for cookie-authenticated request"},
            )

    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    # Allow same-origin publickey credentials for WebAuthn passkeys while keeping mic/geo locked down.
    response.headers.setdefault(
        "Permissions-Policy",
        "camera=(self), microphone=(), geolocation=(), publickey-credentials-get=(self), publickey-credentials-create=(self)",
    )
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Token", "X-Requested-With"],
)

app.include_router(auth.router)
app.include_router(directory.router)
app.include_router(members.router)
app.include_router(contributions.router)
app.include_router(expenses_routes.router)
app.include_router(budgets_routes.router)
app.include_router(reports.router)
app.include_router(reports.audit_router)
app.include_router(exports.router)
app.include_router(portal.router)
app.include_router(attendance_routes.router)
app.include_router(welfare_routes.router)
app.include_router(dept_finance_routes.router)
app.include_router(announcements_routes.router)
app.include_router(assets_routes.router)
app.include_router(platform_routes.router)
app.include_router(push_routes.router)


@app.get("/api/health")
def health_check():
    return {"status": "ok"}