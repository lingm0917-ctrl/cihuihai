from __future__ import annotations

import re
from fastapi import APIRouter, Depends, File, Form, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.catalog import invalidate_reverse_graph_index
from app.core.database import get_db
from app.core.deps import api_error, require_admin
from app.models.entities import Episode, User, VocabWord
from app.schemas.contracts import (
    AdminEpisodeUpsertRequest,
    AdminQuotaUpdateRequest,
    AdminUserOut,
    CustomVocabImportRequest,
    SceneAssetOut,
)
from app.services.media_service import upload_and_optimize_scene
from app.validators.script_validator import validate_episode_script

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/users", response_model=list[AdminUserOut])
async def list_users(
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    users = (await db.scalars(select(User).order_by(User.created_at.desc()))).all()
    return [
        AdminUserOut(
            id=u.id,
            username=u.username,
            email=u.email,
            role=u.role,
            isActive=u.is_active,
            dailyAiLimit=u.daily_ai_limit,
            monthlyAiLimit=u.monthly_ai_limit,
            xp=u.xp,
            createdAt=u.created_at.isoformat(),
        )
        for u in users
    ]


@router.patch("/users/{user_id}/quota", response_model=AdminUserOut)
async def update_user_quota(
    user_id: str,
    req: AdminQuotaUpdateRequest,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    u = await db.get(User, user_id)
    if not u:
        raise api_error(status.HTTP_404_NOT_FOUND, "USER_NOT_FOUND", "用户不存在。")
    if req.dailyAiLimit is not None:
        u.daily_ai_limit = req.dailyAiLimit
    if req.monthlyAiLimit is not None:
        u.monthly_ai_limit = req.monthlyAiLimit
    if req.isActive is not None:
        u.is_active = req.isActive
    await db.commit()
    await db.refresh(u)
    return AdminUserOut(
        id=u.id,
        username=u.username,
        email=u.email,
        role=u.role,
        isActive=u.is_active,
        dailyAiLimit=u.daily_ai_limit,
        monthlyAiLimit=u.monthly_ai_limit,
        xp=u.xp,
        createdAt=u.created_at.isoformat(),
    )


@router.post("/vocab/bulk-upsert")
async def admin_bulk_upsert_vocab(
    req: CustomVocabImportRequest,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    upserted = 0
    for item in req.words:
        slug = re.sub(r"[^a-z0-9]+", "_", item.lemma.lower()).strip("_")
        wid = item.id or f"w_{slug}"
        existing = await db.get(VocabWord, wid)
        if existing is None:
            db.add(
                VocabWord(
                    id=wid,
                    chapter_id=item.chapterId,
                    owner_user_id=None,
                    lemma=item.lemma.strip(),
                    phonetic_uk=item.phoneticUK,
                    phonetic_us=item.phoneticUS,
                    pos=item.pos,
                    core_meaning_zh=item.coreMeaningZh.strip(),
                    english_cue=item.englishCue or f"IELTS vocabulary: {item.lemma}",
                    etymology_hint=item.etymologyHint,
                    ielts_synonyms_json=item.ieltsSynonyms,
                    collocations_json=item.collocations,
                    band_level=item.bandLevel,
                )
            )
        else:
            existing.chapter_id = item.chapterId
            existing.lemma = item.lemma.strip()
            existing.phonetic_uk = item.phoneticUK
            existing.phonetic_us = item.phoneticUS
            existing.pos = item.pos
            existing.core_meaning_zh = item.coreMeaningZh.strip()
            existing.english_cue = item.englishCue or existing.english_cue
            existing.etymology_hint = item.etymologyHint or existing.etymology_hint
            existing.ielts_synonyms_json = item.ieltsSynonyms
            existing.collocations_json = item.collocations
            existing.band_level = item.bandLevel
        upserted += 1
    await db.commit()
    invalidate_reverse_graph_index()
    return {"upserted": upserted}


@router.post("/episodes/upsert")
async def admin_upsert_episode(
    req: AdminEpisodeUpsertRequest,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    val = validate_episode_script(req.script)
    if not val.valid:
        raise api_error(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "INVALID_EPISODE_SCRIPT",
            "剧本未通过结构校验",
            {"errors": val.errors},
        )
    ep_id = req.script["id"]
    existing = await db.get(Episode, ep_id)
    if existing is None:
        db.add(
            Episode(
                id=ep_id,
                chapter_id=req.script["chapterId"],
                author_user_id=None,
                source=req.script.get("source", "builtin"),
                visibility=req.visibility,
                genre=req.script.get("genre", "mystery"),
                title=req.script["title"],
                subtitle=req.script.get("subtitle", ""),
                estimated_minutes=int(req.script.get("estimatedMinutes", 3)),
                target_word_ids_json=req.script.get("targetWordIds", []),
                review_word_ids_json=req.script.get("reviewWordIds", []),
                script_json=req.script,
            )
        )
    else:
        existing.chapter_id = req.script["chapterId"]
        existing.visibility = req.visibility
        existing.title = req.script["title"]
        existing.subtitle = req.script.get("subtitle", "")
        existing.script_json = req.script
    await db.commit()
    return {"ok": True, "episodeId": ep_id, "warnings": val.warnings}


@router.post("/scenes/upload", response_model=SceneAssetOut)
async def admin_upload_scene(
    key: str = Form(...),
    chapterId: str = Form(...),
    promptSummary: str = Form(...),
    moodAffinity: str = Form("neutral"),
    file: UploadFile = File(...),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    return await upload_and_optimize_scene(
        db,
        key=key,
        chapter_id=chapterId,
        prompt_summary=promptSummary,
        mood_affinity=moodAffinity,
        file=file,
    )
