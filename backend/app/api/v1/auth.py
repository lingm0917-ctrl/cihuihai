from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import auth_rate_limiter, client_ip, get_current_user
from app.models.entities import User
from app.schemas.contracts import (
    LoginRequest,
    LogoutRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserProfileResponse,
)
from app.services.auth_service import (
    build_user_profile,
    login_user,
    register_user,
    revoke_refresh_token,
    rotate_refresh_token,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse)
async def register(
    req: RegisterRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    auth_rate_limiter.check(f"reg:{client_ip(request)}")
    return await register_user(db, req)


@router.post("/login", response_model=TokenResponse)
async def login(
    req: LoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    auth_rate_limiter.check(f"login:{client_ip(request)}")
    return await login_user(db, req)


@router.post("/refresh", response_model=TokenResponse)
async def refresh(
    req: RefreshRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    auth_rate_limiter.check(f"refresh:{client_ip(request)}")
    return await rotate_refresh_token(db, req.refreshToken, req.deviceLabel)


@router.post("/logout")
async def logout(
    req: LogoutRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await revoke_refresh_token(db, user.id, req.refreshToken)
    return {"ok": True}


@router.get("/me", response_model=UserProfileResponse)
async def me(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await build_user_profile(db, user)
