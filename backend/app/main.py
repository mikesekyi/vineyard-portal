from contextlib import asynccontextmanager
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import models  # noqa: F401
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


def _get_allowed_origins() -> list[str]:
    raw_origins = os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173",
    )
    origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]
    return origins or ["http://localhost:5173", "http://127.0.0.1:5173"]


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="VineYard Church Management API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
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