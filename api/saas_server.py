"""
ASGI app for the UX researcher API.

Opening this file gives you the complete picture of what is exposed: only the
routers imported below are mounted, so nothing else can be reached on this URL.

What this app contains:
  • CORS narrowed to the web origin (env-configurable)
  • Strict security headers (CSP, HSTS, frame-deny)
  • Rate limiting (shared limiter, XFF-aware)
  • TrustedHost guard so spoofed Host headers can't hit it
  • Request-ID tracing
  • Health endpoint that leaks no version info
  • Routers: auth, projects, contacts, interview (participant runtime),
    voice (ElevenLabs custom-LLM callback)

What this app deliberately does NOT contain:
  • /docs and /redoc — disabled. The route map is not for the public.

Run via:
  PYTHONPATH=. uvicorn api.saas_server:app --host 0.0.0.0 --port ${PORT:-8000}
"""

from __future__ import annotations

import os
import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from starlette.middleware.base import BaseHTTPMiddleware

from agents.saas.db import is_configured as saas_db_configured
from agents.shared.log import get_logger, set_request_id
from agents.shared.ratelimit import limiter

logger = get_logger("saas_server")


# Fail fast if mis-configured — the slim app is useless without Postgres.
if not saas_db_configured():
    raise RuntimeError(
        "api.saas_server requires DATABASE_URL. Set it to a Postgres URL, "
        "e.g. postgresql://user@localhost:5432/ux_researcher"
    )

# Import routers ONLY after the DATABASE_URL check so failures are clearer.
from api.saas.auth_router import router as saas_auth_router  # noqa: E402
from api.saas.contacts_router import router as saas_contacts_router  # noqa: E402
from api.saas.interview_router import router as saas_interview_router  # noqa: E402
from api.saas.projects_router import router as saas_projects_router  # noqa: E402
from api.saas.voice_router import router as saas_voice_router  # noqa: E402


# ── App ─────────────────────────────────────────────────────────────────────


app = FastAPI(
    title="Agent-Fig Research",
    # docs intentionally disabled in this deployment — see module docstring.
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


# ── Rate limiting ───────────────────────────────────────────────────────────


app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)


# ── Security headers ────────────────────────────────────────────────────────


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Defense-in-depth headers on every response.

    CSP is conservative because this app serves JSON only — no HTML — so
    we don't need any script/style allowances. The web frontend lives on
    a separate Vercel origin.
    """

    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'none'; "
            "frame-ancestors 'none'; "
            "base-uri 'none'; "
            "form-action 'none'"
        )
        response.headers["Strict-Transport-Security"] = (
            "max-age=63072000; includeSubDomains; preload"
        )
        # Strip server fingerprinting. Starlette's MutableHeaders has no
        # dict-style .pop() — must check membership then del.
        if "server" in response.headers:
            del response.headers["server"]
        return response


app.add_middleware(SecurityHeadersMiddleware)


# ── TrustedHost — drop requests with spoofed Host headers ───────────────────
# SAAS_ALLOWED_HOSTS is a comma-separated list; '*' acceptable only for dev.

_allowed_hosts_raw = os.getenv("SAAS_ALLOWED_HOSTS", "*")
_allowed_hosts = [h.strip() for h in _allowed_hosts_raw.split(",") if h.strip()]
app.add_middleware(TrustedHostMiddleware, allowed_hosts=_allowed_hosts)


# ── Request ID — privacy-safe correlation IDs ───────────────────────────────


class RequestIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or f"req_{uuid.uuid4().hex[:12]}"
        set_request_id(request_id)
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        return response


app.add_middleware(RequestIdMiddleware)


# ── CORS — narrow to the SaaS web origin ────────────────────────────────────
# Multiple origins comma-separated. Wildcards are intentionally not allowed
# here; if you need a regex pattern, set SAAS_WEB_ORIGIN_REGEX as well.

_origins_raw = os.getenv("SAAS_WEB_ORIGIN", "http://localhost:3000")
_origins = [o.strip() for o in _origins_raw.split(",") if o.strip()]
_origin_regex = os.getenv("SAAS_WEB_ORIGIN_REGEX") or None

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_origin_regex=_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Request-ID"],
    expose_headers=["X-Request-ID", "RateLimit-Limit", "RateLimit-Remaining", "RateLimit-Reset"],
    max_age=600,
)


# ── Routes ──────────────────────────────────────────────────────────────────


@app.get("/health")
async def health() -> dict[str, str]:
    """Liveness probe — Railway uses this. No version or environment info.

    We deliberately do NOT return software version, branch, build SHA, or
    feature flags here. Health endpoints get crawled by everything; never
    let them double as fingerprinting endpoints.
    """
    return {"status": "ok"}


app.include_router(saas_auth_router, prefix="/api/saas/auth")
app.include_router(saas_projects_router, prefix="/api/saas/projects")
app.include_router(saas_contacts_router, prefix="/api/saas/projects")
app.include_router(saas_interview_router, prefix="/api/saas/r")
app.include_router(saas_voice_router, prefix="/api/saas/voice")


logger.info(
    "SaaS server initialized: %d routes mounted, allowed_hosts=%s, origins=%s",
    len([r for r in app.routes if hasattr(r, "path")]),
    _allowed_hosts,
    _origins,
)
