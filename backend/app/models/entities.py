from __future__ import annotations

import uuid
from datetime import datetime, timezone
from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    email: Mapped[str | None] = mapped_column(String(160), unique=True, nullable=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[str] = mapped_column(String(16), default="user", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    # 0 = unlimited
    daily_ai_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    monthly_ai_limit: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    daily_visual_limit: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    token_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    xp: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    streak_days: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    last_active_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    daily_words_reviewed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    daily_goal_words: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    preferences_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    device_label: Mapped[str | None] = mapped_column(String(128), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Chapter(Base):
    __tablename__ = "chapters"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    order_num: Mapped[int] = mapped_column(Integer, unique=True, nullable=False)
    book_source: Mapped[str] = mapped_column(
        String(24), default="ielts_22", index=True, nullable=False
    )
    title_zh: Mapped[str] = mapped_column(String(64), nullable=False)
    title_en: Mapped[str] = mapped_column(String(128), nullable=False)
    subtitle_genre: Mapped[str] = mapped_column(String(128), nullable=False)
    cover_scene_key: Mapped[str] = mapped_column(String(64), nullable=False)
    recommended_genres_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    theme_accent: Mapped[str] = mapped_column(String(24), default="#F59E0B", nullable=False)
    playable: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class SceneAsset(Base):
    __tablename__ = "scene_assets"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    chapter_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("chapters.id", ondelete="CASCADE"), index=True, nullable=False
    )
    media_url: Mapped[str] = mapped_column(String(255), nullable=False)
    prompt_summary: Mapped[str] = mapped_column(String(255), nullable=False)
    mood_affinity: Mapped[str] = mapped_column(String(24), default="neutral", nullable=False)
    fallback_gradient: Mapped[str] = mapped_column(Text, nullable=False)
    width: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    size_kb: Mapped[float | None] = mapped_column(Float, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class VocabWord(Base):
    __tablename__ = "vocab_words"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    chapter_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("chapters.id", ondelete="CASCADE"), index=True, nullable=False
    )
    owner_user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True
    )
    lemma: Mapped[str] = mapped_column(String(96), index=True, nullable=False)
    phonetic_uk: Mapped[str] = mapped_column(String(96), default="", nullable=False)
    phonetic_us: Mapped[str | None] = mapped_column(String(96), nullable=True)
    pos: Mapped[str] = mapped_column(String(16), default="n.", nullable=False)
    core_meaning_zh: Mapped[str] = mapped_column(String(255), nullable=False)
    english_cue: Mapped[str] = mapped_column(Text, nullable=False)
    etymology_hint: Mapped[str | None] = mapped_column(Text, nullable=True)
    ielts_synonyms_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    collocations_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    relations_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    band_level: Mapped[float] = mapped_column(Float, default=6.5, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class Episode(Base):
    __tablename__ = "episodes"

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    chapter_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("chapters.id", ondelete="CASCADE"), index=True, nullable=False
    )
    author_user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    source: Mapped[str] = mapped_column(String(16), default="builtin", nullable=False)
    visibility: Mapped[str] = mapped_column(String(16), default="public", nullable=False)
    genre: Mapped[str] = mapped_column(String(24), default="mystery", nullable=False)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    subtitle: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    estimated_minutes: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    target_word_ids_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    review_word_ids_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    script_json: Mapped[dict] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class UserWordProgress(Base):
    __tablename__ = "user_word_progress"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    word_id: Mapped[str] = mapped_column(String(96), primary_key=True)
    status: Mapped[str] = mapped_column(String(16), default="new", nullable=False)
    stability: Mapped[float] = mapped_column(Float, default=0.4, nullable=False)
    difficulty: Mapped[float] = mapped_column(Float, default=5.0, nullable=False)
    reps: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    lapses: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    due_at: Mapped[int] = mapped_column(BigInteger, default=0, nullable=False)
    last_reviewed_at: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    last_episode_id: Mapped[str | None] = mapped_column(String(96), nullable=True)
    manual_override: Mapped[str | None] = mapped_column(String(16), nullable=True)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, index=True, nullable=False
    )

    __table_args__ = (
        Index("ix_uwp_user_due", "user_id", "due_at"),
        Index("ix_uwp_user_updated", "user_id", "updated_at"),
    )


class UserEpisodeCompletion(Base):
    __tablename__ = "user_episode_completions"

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    episode_id: Mapped[str] = mapped_column(String(96), primary_key=True)
    best_rank: Mapped[str] = mapped_column(String(4), default="A", nullable=False)
    best_accuracy: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    play_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, index=True, nullable=False
    )


class AiUsageLog(Base):
    __tablename__ = "ai_usage_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    action: Mapped[str] = mapped_column(String(24), default="episode", index=True, nullable=False)
    episode_id: Mapped[str | None] = mapped_column(String(96), nullable=True)
    provider: Mapped[str] = mapped_column(String(64), default="openai-compat", nullable=False)
    model: Mapped[str] = mapped_column(String(96), default="", nullable=False)
    used_byok: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", index=True, nullable=False)
    prompt_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    completion_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True, nullable=False
    )

    __table_args__ = (
        Index(
            "ix_ai_usage_user_byok_status_created",
            "user_id",
            "used_byok",
            "status",
            "created_at",
        ),
        Index("ix_ai_usage_action_status_created", "action", "status", "created_at"),
    )


class GlossCache(Base):
    __tablename__ = "gloss_cache"

    lemma: Mapped[str] = mapped_column(String(96), primary_key=True)
    pos: Mapped[str] = mapped_column(String(24), default="", nullable=False)
    zh: Mapped[str | None] = mapped_column(String(255), nullable=True)
    en: Mapped[str | None] = mapped_column(Text, nullable=True)
    phonetic: Mapped[str | None] = mapped_column(String(96), nullable=True)
    source: Mapped[str] = mapped_column(String(24), default="online_dict", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class AudioAsset(Base):
    __tablename__ = "audio_assets"

    cache_key: Mapped[str] = mapped_column(String(128), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    accent: Mapped[str] = mapped_column(String(16), nullable=False)
    voice_name: Mapped[str] = mapped_column(String(64), nullable=False)
    text_preview: Mapped[str] = mapped_column(String(160), nullable=False)
    file_rel_path: Mapped[str] = mapped_column(String(255), nullable=False)
    media_url: Mapped[str] = mapped_column(String(255), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    hit_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_accessed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True, nullable=False
    )


class WordVisualAsset(Base):
    __tablename__ = "word_visual_assets"

    word_id: Mapped[str] = mapped_column(
        String(96), ForeignKey("vocab_words.id", ondelete="CASCADE"), primary_key=True
    )
    kind: Mapped[str] = mapped_column(String(24), default="text_only", nullable=False)
    image_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    plate_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    dk_title: Mapped[str | None] = mapped_column(String(128), nullable=True)
    dk_page: Mapped[int | None] = mapped_column(Integer, nullable=True)
    svg_markup: Mapped[str] = mapped_column(Text, default="", nullable=False)
    mnemonic_caption: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    scene_concept: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    provider: Mapped[str] = mapped_column(String(32), default="dk_book", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    __table_args__ = (Index("ix_wva_dk_title_page", "dk_title", "dk_page"),)
