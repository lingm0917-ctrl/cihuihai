from __future__ import annotations

from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from sqlalchemy import text
from app.api.v1 import admin, ai, auth, catalog, sync, tts, visuals
from app.core.config import get_settings
from app.core.database import AsyncSessionLocal, Base, engine
from app.services.auth_service import ensure_initial_admin


async def _ensure_schema_columns(conn) -> None:
    """Idempotent lightweight column migration for SQLite tables upgraded in place."""
    ch_res = await conn.execute(text("PRAGMA table_info(chapters)"))
    ch_cols = {row[1] for row in ch_res.fetchall()}
    if ch_cols and "book_source" not in ch_cols:
        await conn.execute(
            text("ALTER TABLE chapters ADD COLUMN book_source VARCHAR(24) NOT NULL DEFAULT 'ielts_22'")
        )

    vw_res = await conn.execute(text("PRAGMA table_info(vocab_words)"))
    vw_cols = {row[1] for row in vw_res.fetchall()}
    if vw_cols and "relations_json" not in vw_cols:
        await conn.execute(
            text("ALTER TABLE vocab_words ADD COLUMN relations_json JSON NOT NULL DEFAULT '{}'")
        )

    res = await conn.execute(text("PRAGMA table_info(word_visual_assets)"))
    cols = {row[1] for row in res.fetchall()}
    if not cols:
        return
    migrations = [
        ("kind", "VARCHAR(24) NOT NULL DEFAULT 'text_only'"),
        ("image_url", "VARCHAR(255)"),
        ("plate_url", "VARCHAR(255)"),
        ("dk_title", "VARCHAR(128)"),
        ("dk_page", "INTEGER"),
    ]
    for col_name, col_def in migrations:
        if col_name not in cols:
            await conn.execute(text(f"ALTER TABLE word_visual_assets ADD COLUMN {col_name} {col_def}"))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _ensure_schema_columns(conn)
    async with AsyncSessionLocal() as db:
        await ensure_initial_admin(db)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(_request: Request, exc: HTTPException):
        if isinstance(exc.detail, dict) and "error" in exc.detail:
            return JSONResponse(status_code=exc.status_code, content=exc.detail)
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": f"HTTP_{exc.status_code}", "message": str(exc.detail)}},
        )

    @app.get("/api/v1/health")
    async def health():
        return {"status": "ok", "service": settings.app_name}

    app.include_router(auth.router, prefix="/api/v1")
    app.include_router(catalog.router, prefix="/api/v1")
    app.include_router(sync.router, prefix="/api/v1")
    app.include_router(ai.router, prefix="/api/v1")
    app.include_router(tts.router, prefix="/api/v1")
    app.include_router(visuals.router, prefix="/api/v1")
    app.include_router(admin.router, prefix="/api/v1")

    # Serve uploaded/curated scene media directly during dev (Nginx serves directly in prod)
    media_dir = settings.media_path
    app.mount(settings.public_media_prefix, StaticFiles(directory=str(media_dir)), name="media")

    return app


app = create_app()
