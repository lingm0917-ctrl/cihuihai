from __future__ import annotations

import io
import re
from fastapi import UploadFile, status
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.deps import api_error
from app.models.entities import SceneAsset
from app.schemas.contracts import SceneAssetOut

SAFE_KEY_RE = re.compile(r"^[a-z0-9_]{3,64}$")
DEFAULT_GRADIENT = (
    "radial-gradient(circle at 65% 30%, rgba(245,158,11,0.22), transparent 55%), "
    "linear-gradient(160deg, #162033 0%, #0B1020 100%)"
)


async def upload_and_optimize_scene(
    db: AsyncSession,
    *,
    key: str,
    chapter_id: str,
    prompt_summary: str,
    mood_affinity: str,
    file: UploadFile,
) -> SceneAssetOut:
    if not SAFE_KEY_RE.match(key):
        raise api_error(
            status.HTTP_400_BAD_REQUEST,
            "INVALID_SCENE_KEY",
            "sceneKey 仅支持 3~64 位小写字母、数字和下划线。",
        )

    raw_bytes = await file.read()
    if len(raw_bytes) > 15 * 1024 * 1024:
        raise api_error(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "FILE_TOO_LARGE", "图片大小不能超过 15 MB。")

    try:
        img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    except Exception:
        raise api_error(status.HTTP_400_BAD_REQUEST, "INVALID_IMAGE", "无法解析上传的图片文件。")

    # Normalize cleanly to max 1280x720 while preserving aspect ratio
    img.thumbnail((1280, 720), Image.Resampling.LANCZOS)
    settings = get_settings()
    out_file = settings.media_path / "scenes" / f"{key}.webp"
    img.save(out_file, format="WEBP", quality=82, method=6)
    size_kb = round(out_file.stat().st_size / 1024, 1)
    media_url = f"{settings.public_media_prefix.rstrip('/')}/scenes/{key}.webp"

    existing = await db.get(SceneAsset, key)
    if existing is None:
        existing = SceneAsset(
            key=key,
            chapter_id=chapter_id,
            media_url=media_url,
            prompt_summary=prompt_summary,
            mood_affinity=mood_affinity,
            fallback_gradient=DEFAULT_GRADIENT,
            width=img.width,
            height=img.height,
            size_kb=size_kb,
        )
        db.add(existing)
    else:
        existing.chapter_id = chapter_id
        existing.media_url = media_url
        existing.prompt_summary = prompt_summary
        existing.mood_affinity = mood_affinity
        existing.width = img.width
        existing.height = img.height
        existing.size_kb = size_kb

    await db.commit()
    return SceneAssetOut(
        key=existing.key,
        chapterId=existing.chapter_id,
        url=existing.media_url,
        promptSummary=existing.prompt_summary,
        moodAffinity=existing.mood_affinity,
        fallbackGradient=existing.fallback_gradient,
    )
