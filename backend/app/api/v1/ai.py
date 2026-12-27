from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.entities import User
from app.schemas.contracts import AiQuotaResponse, GenerateEpisodeRequest
from app.services.ai_story_service import generate_ai_episode
from app.services.auth_service import build_ai_quota

router = APIRouter(prefix="/ai", tags=["ai"])


@router.get("/quota", response_model=AiQuotaResponse)
async def get_quota(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await build_ai_quota(db, user)


@router.post("/generate-episode")
async def generate_episode(
    req: GenerateEpisodeRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await generate_ai_episode(db, user, req)
