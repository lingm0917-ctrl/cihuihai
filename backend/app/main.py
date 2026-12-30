from __future__ import annotations

from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from sqlalchemy import text
from app.api.v1 import admin, ai, auth, catalog, sync, tts, visuals
from app.core.config import Settings, get_settings
from app.core.database import AsyncSessionLocal, Base, engine
from app.services.auth_service import ensure_initial_admin


def validate_production_config(settings: Settings) -> None:
    """Fail-closed startup guard for production deployments."""
    if settings.app_env.strip().lower() != "production":
        return

    errors: list[str] = []

    jwt_secret = settings.jwt_secret.strip()
    jwt_low = jwt_secret.lower()
    if (
        len(jwt_secret) < 32
        or "dev-only" in jwt_low
        or "change-me" in jwt_low
        or "change_me" in jwt_low
    ):
        errors.append("JWT_SECRET must be >= 32 characters and not a default placeholder")

    admin_pw = settings.admin_password.strip()
    pw_low = admin_pw.lower()
    if len(admin_pw) < 12 or "change_me" in pw_low or "change-me" in pw_low:
        errors.append("ADMIN_PASSWORD must be >= 12 characters and must not contain CHANGE_ME")

    if settings.registration_mode.strip().lower() == "invite_only":
        codes = settings.invite_code_set
        if not codes or any(
            "change_me" in c.lower() or "change-me" in c.lower() for c in codes
        ):
            errors.append(
                "INVITE_CODES must be non-empty and must not contain CHANGE_ME in invite_only mode"
            )

    if errors:
        raise RuntimeError("Production startup check failed: " + "; ".join(errors))


async def _ensure_schema_columns(conn) -> None:
    """Idempotent lightweight column & index migration for SQLite tables upgraded in place."""
    u_res = await conn.execute(text("PRAGMA table_info(users)"))
    u_cols = {row[1] for row in u_res.fetchall()}
    if u_cols:
        if "daily_visual_limit" not in u_cols:
            await conn.execute(
                text("ALTER TABLE users ADD COLUMN daily_visual_limit INTEGER NOT NULL DEFAULT 5")
            )
        if "token_version" not in u_cols:
            await conn.execute(
                text("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1")
            )

    ai_res = await conn.execute(text("PRAGMA table_info(ai_usage_logs)"))
    ai_cols = {row[1] for row in ai_res.fetchall()}
    if ai_cols and "action" not in ai_cols:
        await conn.execute(
            text("ALTER TABLE ai_usage_logs ADD COLUMN action VARCHAR(24) NOT NULL DEFAULT 'episode'")
        )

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
    if cols:
        migrations = [
            ("kind", "VARCHAR(24) NOT NULL DEFAULT 'text_only'"),
            ("image_url", "VARCHAR(255)"),
            ("plate_url", "VARCHAR(255)"),
            ("dk_title", "VARCHAR(128)"),
            ("dk_page", "INTEGER"),
        ]
        for col_name, col_def in migrations:
            if col_name not in cols:
                await conn.execute(
                    text(f"ALTER TABLE word_visual_assets ADD COLUMN {col_name} {col_def}")
                )

    # Idempotent composite indexes for hot queries & quota checks
    index_stmts = [
        "CREATE INDEX IF NOT EXISTS ix_wva_dk_title_page ON word_visual_assets (dk_title, dk_page)",
        "CREATE INDEX IF NOT EXISTS ix_uwp_user_updated ON user_word_progress (user_id, updated_at)",
        "CREATE INDEX IF NOT EXISTS ix_ai_usage_user_byok_status_created ON ai_usage_logs (user_id, used_byok, status, created_at)",
        "CREATE INDEX IF NOT EXISTS ix_ai_usage_action_status_created ON ai_usage_logs (action, status, created_at)",
    ]
    for stmt in index_stmts:
        await conn.execute(text(stmt))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate_production_config(get_settings())
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _ensure_schema_columns(conn)
    async with AsyncSessionLocal() as db:
        await ensure_initial_admin(db)
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    is_prod = settings.app_env.strip().lower() == "production"
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        lifespan=lifespan,
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        openapi_url=None if is_prod else "/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept"],
        expose_headers=["X-Lexi-Audio-Cache", "X-Lexi-Audio-Url"],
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
