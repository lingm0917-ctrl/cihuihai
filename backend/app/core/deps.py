from __future__ import annotations

import asyncio
import time
from collections import defaultdict, deque
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import decode_access_token
from app.models.entities import User

bearer_scheme = HTTPBearer(auto_error=False)


def api_error(status_code: int, code: str, message: str, details=None) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"error": {"code": code, "message": message, "details": details}},
    )


async def get_optional_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User | None:
    if not credentials or not credentials.credentials:
        return None
    try:
        payload = decode_access_token(credentials.credentials)
    except jwt.ExpiredSignatureError:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "TOKEN_EXPIRED", "登录态已过期，请刷新令牌。")
    except jwt.InvalidTokenError:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "INVALID_TOKEN", "无效的访问令牌。")

    user_id = payload.get("sub")
    if not user_id:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "INVALID_TOKEN", "令牌缺少用户标识。")

    user = await db.scalar(select(User).where(User.id == user_id))
    if not user or not user.is_active:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "USER_DISABLED", "账号不存在或已停用。")
    return user


async def get_current_user(user: User | None = Depends(get_optional_user)) -> User:
    if not user:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "AUTH_REQUIRED", "请先登录后再操作。")
    return user


async def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise api_error(status.HTTP_403_FORBIDDEN, "ADMIN_REQUIRED", "需要管理员权限。")
    return user


# Lightweight sliding-window rate limiter for auth endpoints (anti-brute-force)
class SlidingWindowLimiter:
    def __init__(self, max_hits: int, window_seconds: int):
        self.max_hits = max_hits
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        q = self._hits[key]
        while q and now - q[0] > self.window_seconds:
            q.popleft()
        if len(q) >= self.max_hits:
            raise api_error(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "RATE_LIMITED",
                "请求过于频繁，请稍后再试。",
            )
        q.append(now)


auth_rate_limiter = SlidingWindowLimiter(max_hits=20, window_seconds=60)
_user_ai_locks: dict[str, asyncio.Lock] = {}


def get_user_ai_lock(user_id: str) -> asyncio.Lock:
    lock = _user_ai_locks.get(user_id)
    if lock is None:
        lock = asyncio.Lock()
        _user_ai_locks[user_id] = lock
    return lock


def client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"
