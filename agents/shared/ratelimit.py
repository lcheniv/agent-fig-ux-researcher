"""
Rate limiting for the public participant endpoints.

slowapi is the FastAPI-friendly wrapper around the `limits` library.
Per-IP buckets, in-memory backend. That's right for a single-instance
Railway deployment. If we go multi-instance, swap `storage_uri` to
Redis without changing the call sites.

Resolving the client IP:
  We sit behind Railway/Vercel which set X-Forwarded-For. The default
  slowapi key (`get_remote_address`) reads `request.client.host`, which
  in that setup is the *upstream proxy* — every request would share the
  same bucket. So we prefer the first hop in X-Forwarded-For, falling
  back to `request.client.host` for local dev.

Spoofing risk: X-Forwarded-For is attacker-controlled in principle, but
on Railway/Vercel the platform overwrites it with the real client IP
before our app sees it. If we ever ship on a host that DOESN'T
sanitize it (bare Docker behind nginx?), we'd need to read X-Real-IP
or trust only the LAST hop. Documenting the assumption here so future
me doesn't quietly break it.

Tunable via env:
  RATELIMIT_ENABLED   default "true" — set "false" in tests
  RATELIMIT_STORAGE   default "memory://" — swap to redis://… if needed
"""

from __future__ import annotations

import os

from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address


def _key_from_request(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for")
    if xff:
        # First hop = original client. Subsequent hops are proxies we
        # explicitly trust on Railway/Vercel.
        return xff.split(",")[0].strip()
    return get_remote_address(request)


def _enabled() -> bool:
    return os.getenv("RATELIMIT_ENABLED", "true").lower() != "false"


limiter = Limiter(
    key_func=_key_from_request,
    storage_uri=os.getenv("RATELIMIT_STORAGE", "memory://"),
    enabled=_enabled(),
    # Send standard RateLimit-* headers so clients can self-pace.
    headers_enabled=True,
)


__all__ = ["limiter"]
