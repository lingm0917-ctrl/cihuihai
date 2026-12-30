from __future__ import annotations

import asyncio
import time
from collections import deque
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import decode_access_token
from app.models.entities import User, VocabWord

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

    token_tv = payload.get("tv")
    try:
        tv_int = int(token_tv) if token_tv is not None else -1
    except (TypeError, ValueError):
        tv_int = -1
    if tv_int != int(user.token_version):
        raise api_error(status.HTTP_401_UNAUTHORIZED, "TOKEN_REVOKED", "登录态已失效，请重新登录。")
    return user


async def get_current_user(user: User | None = Depends(get_optional_user)) -> User:
    if not user:
        raise api_error(status.HTTP_401_UNAUTHORIZED, "AUTH_REQUIRED", "请先登录后再操作。")
    return user


async def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise api_error(status.HTTP_403_FORBIDDEN, "ADMIN_REQUIRED", "需要管理员权限。")
    return user


async def get_visible_word(
    db: AsyncSession, word_id: str, user: User | None
) -> VocabWord:
    """Return word if it is official (owner_user_id IS NULL) or owned by current user; else 404."""
    word = await db.get(VocabWord, word_id)
    if word is None:
        raise api_error(status.HTTP_404_NOT_FOUND, "WORD_NOT_FOUND", "词条不存在。")
    if word.owner_user_id is not None and (user is None or word.owner_user_id != user.id):
        raise api_error(status.HTTP_404_NOT_FOUND, "WORD_NOT_FOUND", "词条不存在。")
    return word


# Bounded sliding-window rate limiter with periodic stale-key GC
class SlidingWindowLimiter:
    def __init__(self, max_hits: int, window_seconds: int, max_keys: int = 10_000):
        self.max_hits = max_hits
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._hits: dict[str, deque[float]] = {}
        self._last_gc: float = time.monotonic()

    def _gc_if_needed(self, now: float, force: bool = False) -> None:
        if not force and (now - self._last_gc) < max(30.0, float(self.window_seconds)):
            if len(self._hits) < self.max_keys:
                return
        self._last_gc = now
        cutoff = now - self.window_seconds
        stale = [k for k, q in self._hits.items() if not q or q[-1] < cutoff]
        for k in stale:
            del self._hits[k]
        if len(self._hits) >= self.max_keys:
            # Evict oldest-accessed keys to strictly bound memory
            overflow = len(self._hits) - self.max_keys + max(1, self.max_keys // 10)
            oldest = sorted(self._hits.items(), key=lambda kv: kv[1][-1] if kv[1] else 0.0)
            for k, _ in oldest[:overflow]:
                self._hits.pop(k, None)

    def check(self, key: str) -> None:
        now = time.monotonic()
        self._gc_if_needed(now)
        q = self._hits.get(key)
        if q is None:
            if len(self._hits) >= self.max_keys:
                self._gc_if_needed(now, force=True)
            q = deque()
            self._hits[key] = q
        while q and now - q[0] > self.window_seconds:
            q.popleft()
        if len(q) >= self.max_hits:
            raise api_error(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "RATE_LIMITED",
                "请求过于频繁，请稍后再试。",
            )
        q.append(now)

    def reset(self) -> None:
        self._hits.clear()
        self._last_gc = time.monotonic()


class LoginLockoutTracker:
    """Per-identifier brute-force lockout: 10 failures within 15 min -> 15 min lockout."""

    def __init__(
        self,
        max_failures: int = 10,
        window_seconds: int = 900,
        lock_seconds: int = 900,
        max_keys: int = 10_000,
    ):
        self.max_failures = max_failures
        self.window_seconds = window_seconds
        self.lock_seconds = lock_seconds
        self.max_keys = max_keys
        self._failures: dict[str, deque[float]] = {}
        self._locked_until: dict[str, float] = {}
        self._last_gc: float = time.monotonic()

    def _gc(self, now: float) -> None:
        if (now - self._last_gc) < 60.0 and len(self._failures) < self.max_keys:
            return
        self._last_gc = now
        cutoff = now - self.window_seconds
        for k in [k for k, q in self._failures.items() if not q or q[-1] < cutoff]:
            self._failures.pop(k, None)
        for k in [k for k, until in self._locked_until.items() if until <= now]:
            self._locked_until.pop(k, None)
        if len(self._failures) >= self.max_keys:
            oldest = sorted(self._failures.items(), key=lambda kv: kv[1][-1] if kv[1] else 0.0)
            for k, _ in oldest[: max(1, self.max_keys // 10)]:
                self._failures.pop(k, None)

    def check_locked(self, identifier: str) -> None:
        now = time.monotonic()
        self._gc(now)
        key = identifier.strip().lower()
        until = self._locked_until.get(key)
        if until is not None:
            if now < until:
                raise api_error(
                    status.HTTP_429_TOO_MANY_REQUESTS,
                    "ACCOUNT_LOCKED",
                    "密码连续错误次数过多，该账号已临时锁定 15 分钟，请稍后再试。",
                )
            self._locked_until.pop(key, None)

    def record_failure(self, identifier: str) -> None:
        now = time.monotonic()
        self._gc(now)
        key = identifier.strip().lower()
        q = self._failures.setdefault(key, deque())
        while q and now - q[0] > self.window_seconds:
            q.popleft()
        q.append(now)
        if len(q) >= self.max_failures:
            self._locked_until[key] = now + self.lock_seconds
            self._failures.pop(key, None)

    def clear(self, identifier: str) -> None:
        key = identifier.strip().lower()
        self._failures.pop(key, None)
        self._locked_until.pop(key, None)

    def reset(self) -> None:
        self._failures.clear()
        self._locked_until.clear()
        self._last_gc = time.monotonic()


auth_rate_limiter = SlidingWindowLimiter(max_hits=20, window_seconds=60)
login_lockout_tracker = LoginLockoutTracker(max_failures=10, window_seconds=900, lock_seconds=900)
_user_ai_locks: dict[str, asyncio.Lock] = {}
_user_visual_locks: dict[str, asyncio.Lock] = {}


def _get_bounded_lock(store: dict[str, asyncio.Lock], key: str) -> asyncio.Lock:
    if len(store) > 5000:
        idle = [k for k, lk in store.items() if not lk.locked()]
        for k in idle[:1000]:
            store.pop(k, None)
    lock = store.get(key)
    if lock is None:
        lock = asyncio.Lock()
        store[key] = lock
    return lock


def get_user_ai_lock(user_id: str) -> asyncio.Lock:
    return _get_bounded_lock(_user_ai_locks, user_id)


def get_user_visual_lock(user_id: str) -> asyncio.Lock:
    return _get_bounded_lock(_user_visual_locks, user_id)


def client_ip(request: Request) -> str:
    """Trust X-Real-IP ONLY when peer is local reverse proxy (127.0.0.1 / ::1); ignore X-Forwarded-For."""
    peer = request.client.host if request.client else "unknown"
    if peer in ("127.0.0.1", "::1"):
        real_ip = (request.headers.get("x-real-ip") or "").strip()
        if real_ip:
            return real_ip
    return peer
