from __future__ import annotations

from datetime import datetime, timedelta, timezone
from fastapi import status
from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.deps import api_error, login_lockout_tracker
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password_async,
    hash_token,
    verify_password_async,
)
from app.models.entities import AiUsageLog, RefreshToken, User, UserEpisodeCompletion
from app.schemas.contracts import (
    AiQuotaResponse,
    LoginRequest,
    RegisterRequest,
    TokenResponse,
    UserProfileResponse,
    UserStatsPayload,
)

MAX_DAILY_EPISODE_REFUNDS = 2


async def ensure_initial_admin(db: AsyncSession) -> None:
    settings = get_settings()
    existing = await db.scalar(select(User).where(User.username == settings.admin_username))
    if existing:
        return
    admin = User(
        username=settings.admin_username,
        email=None,
        password_hash=await hash_password_async(settings.admin_password),
        role="admin",
        is_active=True,
        daily_ai_limit=0,
        monthly_ai_limit=0,
        daily_visual_limit=0,
        token_version=1,
    )
    db.add(admin)
    await db.commit()


async def build_ai_quota(db: AsyncSession, user: User) -> AiQuotaResponse:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    daily_used_base = await db.scalar(
        select(func.count(AiUsageLog.id)).where(
            AiUsageLog.user_id == user.id,
            AiUsageLog.action == "episode",
            AiUsageLog.used_byok.is_(False),
            AiUsageLog.status.in_(["pending", "succeeded", "failed"]),
            AiUsageLog.created_at >= day_start,
        )
    )
    daily_refunded = await db.scalar(
        select(func.count(AiUsageLog.id)).where(
            AiUsageLog.user_id == user.id,
            AiUsageLog.action == "episode",
            AiUsageLog.used_byok.is_(False),
            AiUsageLog.status == "refunded",
            AiUsageLog.created_at >= day_start,
        )
    )
    excess_refunds = max(0, int(daily_refunded or 0) - MAX_DAILY_EPISODE_REFUNDS)
    daily_used = int(daily_used_base or 0) + excess_refunds

    monthly_used = await db.scalar(
        select(func.count(AiUsageLog.id)).where(
            AiUsageLog.user_id == user.id,
            AiUsageLog.action == "episode",
            AiUsageLog.used_byok.is_(False),
            AiUsageLog.status.in_(["pending", "succeeded", "failed"]),
            AiUsageLog.created_at >= month_start,
        )
    )

    daily_visual_used = await db.scalar(
        select(func.count(AiUsageLog.id)).where(
            AiUsageLog.user_id == user.id,
            AiUsageLog.action == "visual",
            AiUsageLog.status.in_(["pending", "succeeded"]),
            AiUsageLog.created_at >= day_start,
        )
    )

    is_admin = user.role == "admin"
    unlimited = is_admin or (user.daily_ai_limit == 0 and user.monthly_ai_limit == 0)
    visual_limit = 0 if is_admin else int(user.daily_visual_limit)

    return AiQuotaResponse(
        unlimited=unlimited,
        dailyUsed=daily_used,
        dailyLimit=0 if is_admin else user.daily_ai_limit,
        monthlyUsed=int(monthly_used or 0),
        monthlyLimit=0 if is_admin else user.monthly_ai_limit,
        dailyVisualUsed=int(daily_visual_used or 0),
        dailyVisualLimit=visual_limit,
        defaultModel=settings.llm_model,
        serverLlmConfigured=bool(settings.llm_api_key.strip()),
    )


async def build_user_profile(db: AsyncSession, user: User) -> UserProfileResponse:
    comp_rows = await db.scalars(
        select(UserEpisodeCompletion.episode_id).where(UserEpisodeCompletion.user_id == user.id)
    )
    completed_ids = list(comp_rows.all())
    quota = await build_ai_quota(db, user)
    return UserProfileResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        role=user.role,
        stats=UserStatsPayload(
            xp=user.xp,
            streakDays=user.streak_days,
            lastActiveDate=user.last_active_date,
            dailyWordsReviewed=user.daily_words_reviewed,
            dailyGoalWords=user.daily_goal_words,
            completedEpisodeIds=completed_ids,
        ),
        preferences=user.preferences_json or {},
        quota=quota,
    )


async def issue_tokens_for_user(
    db: AsyncSession, user: User, device_label: str | None = None
) -> TokenResponse:
    settings = get_settings()
    access = create_access_token(user.id, user.username, user.role, user.token_version)
    raw_refresh, token_hash = generate_refresh_token()
    expires_at = datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_expire_days)

    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=token_hash,
            device_label=device_label,
            expires_at=expires_at,
        )
    )
    await db.commit()
    profile = await build_user_profile(db, user)
    return TokenResponse(
        accessToken=access,
        refreshToken=raw_refresh,
        expiresInSeconds=settings.access_token_expire_minutes * 60,
        user=profile,
    )


async def register_user(db: AsyncSession, req: RegisterRequest) -> TokenResponse:
    settings = get_settings()
    if settings.registration_mode == "invite_only":
        if not req.inviteCode or req.inviteCode.strip() not in settings.invite_code_set:
            raise api_error(
                status.HTTP_403_FORBIDDEN,
                "INVALID_INVITE_CODE",
                "当前为邀请码注册模式，请填写有效的邀请码。",
            )

    username_clean = req.username.strip()
    email_clean = req.email.strip().lower() if req.email and req.email.strip() else None

    dup_query = select(User).where(
        or_(
            User.username == username_clean,
            User.email == email_clean if email_clean else False,
        )
    )
    if await db.scalar(dup_query):
        raise api_error(status.HTTP_409_CONFLICT, "USER_EXISTS", "用户名或邮箱已被注册。")

    user = User(
        username=username_clean,
        email=email_clean,
        password_hash=await hash_password_async(req.password),
        role="user",
        is_active=True,
        daily_ai_limit=settings.default_daily_ai_limit,
        monthly_ai_limit=settings.default_monthly_ai_limit,
        daily_visual_limit=settings.default_daily_visual_limit,
        token_version=1,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return await issue_tokens_for_user(db, user, req.deviceLabel)


async def login_user(db: AsyncSession, req: LoginRequest) -> TokenResponse:
    ident = req.identifier.strip()
    login_lockout_tracker.check_locked(ident)

    user = await db.scalar(
        select(User).where(or_(User.username == ident, User.email == ident.lower()))
    )
    if not user or not await verify_password_async(req.password, user.password_hash):
        login_lockout_tracker.record_failure(ident)
        raise api_error(status.HTTP_401_UNAUTHORIZED, "INVALID_CREDENTIALS", "用户名或密码错误。")
    if not user.is_active:
        raise api_error(status.HTTP_403_FORBIDDEN, "USER_DISABLED", "该账号已被停用。")

    login_lockout_tracker.clear(ident)
    return await issue_tokens_for_user(db, user, req.deviceLabel)


async def rotate_refresh_token(
    db: AsyncSession, raw_refresh: str, device_label: str | None = None
) -> TokenResponse:
    th = hash_token(raw_refresh)
    token_row = await db.scalar(select(RefreshToken).where(RefreshToken.token_hash == th))
    now = datetime.now(timezone.utc)
    if not token_row or token_row.revoked_at is not None:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "INVALID_REFRESH", "刷新令牌无效或已注销。")

    exp = token_row.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= now:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "REFRESH_EXPIRED", "登录已过期，请重新登录。")

    user = await db.scalar(select(User).where(User.id == token_row.user_id))
    if not user or not user.is_active:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "USER_DISABLED", "账号不可用。")

    token_row.revoked_at = now
    await db.flush()
    return await issue_tokens_for_user(db, user, device_label or token_row.device_label)


async def revoke_refresh_token(db: AsyncSession, user_id: str, raw_refresh: str | None) -> None:
    now = datetime.now(timezone.utc)
    user = await db.get(User, user_id)
    if raw_refresh:
        th = hash_token(raw_refresh)
        row = await db.scalar(
            select(RefreshToken).where(
                RefreshToken.user_id == user_id, RefreshToken.token_hash == th
            )
        )
        if row and row.revoked_at is None:
            row.revoked_at = now
    else:
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )

    if user is not None:
        user.token_version = int(user.token_version or 1) + 1
    await db.commit()
