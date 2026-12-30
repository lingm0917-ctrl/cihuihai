from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "LexiQuest API"
    app_env: str = "development"
    host: str = "127.0.0.1"
    port: int = 8100

    database_url: str = "sqlite+aiosqlite:///./data/lexiquest.db"

    jwt_secret: str = "dev-only-change-in-production-jwt-secret"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 30

    registration_mode: str = "invite_only"  # "open" | "invite_only"
    invite_codes: str = "CHANGE_ME_INVITE"

    admin_username: str = "admin"
    admin_password: str = "CHANGE_ME_ADMIN_PASSWORD"

    # 0 = unlimited; public beta defaults enforce strict cost control
    default_daily_ai_limit: int = 5
    default_monthly_ai_limit: int = 60
    default_daily_visual_limit: int = 5
    default_daily_lookup_limit: int = 20
    global_daily_ai_calls: int = 300
    global_daily_visual_calls: int = 100

    byok_allowed_hosts: str = (
        "dashscope.aliyuncs.com,"
        "api.deepseek.com,"
        "api.openai.com,"
        "generativelanguage.googleapis.com,"
        "openrouter.ai"
    )

    llm_base_url: str = "https://dashscope.aliyuncs.com/compatible-mode/v1"
    llm_api_key: str = ""
    llm_model: str = "qwen-plus"
    llm_timeout_seconds: int = 90
    image_model: str = "wan2.2-t2i-flash"

    media_root: str = "./media"
    public_media_prefix: str = "/media"
    tts_provider: str = "edge"  # "edge" | "bailian"
    tts_max_cache_mb: int = 500
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,https://localhost,http://localhost,capacitor://localhost"

    @property
    def invite_code_set(self) -> set[str]:
        return {c.strip() for c in self.invite_codes.split(",") if c.strip()}

    @property
    def byok_allowed_host_set(self) -> set[str]:
        return {h.strip().lower() for h in self.byok_allowed_hosts.split(",") if h.strip()}

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def media_path(self) -> Path:
        p = Path(self.media_root)
        p.mkdir(parents=True, exist_ok=True)
        (p / "scenes").mkdir(parents=True, exist_ok=True)
        (p / "words").mkdir(parents=True, exist_ok=True)
        (p / "dk").mkdir(parents=True, exist_ok=True)
        (p / "audio" / "words").mkdir(parents=True, exist_ok=True)
        (p / "audio" / "sentences").mkdir(parents=True, exist_ok=True)
        return p


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    if settings.database_url.startswith("sqlite"):
        db_part = settings.database_url.split("///", 1)[-1]
        if db_part and db_part != ":memory:":
            parent = os.path.dirname(db_part)
            if parent:
                os.makedirs(parent, exist_ok=True)
    return settings
