"""
SaaS auth — Argon2 password hashing, JWT mint/verify, magic-link tokens,
and FastAPI dependencies for current-user / current-org.

Trust model:
  - The Next.js app (Auth.js v5) is the user-facing front door. It collects
    credentials, talks to /api/saas/auth/login, and signs its own session
    cookie. Auth.js then forwards browser requests to FastAPI with a JWT
    signed by JWT_SECRET (shared with Next.js) in the Authorization header.
  - FastAPI verifies that JWT and pulls user_id + org_id out of the claims.
  - The same JWT_SECRET signs magic-link and email-verification tokens
    minted server-side (those are opaque random strings stored hashed in
    auth_tokens, NOT JWTs — JWT is only for session identity).
"""

from __future__ import annotations

import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated
from uuid import UUID

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from agents.saas import models
from agents.saas.db import get_session

# ── Password hashing ─────────────────────────────────────────────────────────

_PH = PasswordHasher()


def hash_password(password: str) -> str:
    return _PH.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        _PH.verify(password_hash, password)
        return True
    except VerifyMismatchError:
        return False


# ── JWT (session identity) ───────────────────────────────────────────────────

JWT_ALGORITHM = "HS256"
SESSION_TTL = timedelta(days=7)


def _jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET") or os.getenv("NEXTAUTH_SECRET")
    if not secret:
        raise RuntimeError("JWT_SECRET (or NEXTAUTH_SECRET) must be set.")
    return secret


def mint_session_jwt(*, user_id: UUID, org_id: UUID | None, email: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "email": email,
        "org_id": str(org_id) if org_id else None,
        "iat": int(now.timestamp()),
        "exp": int((now + SESSION_TTL).timestamp()),
    }
    return jwt.encode(payload, _jwt_secret(), algorithm=JWT_ALGORITHM)


def decode_session_jwt(token: str) -> dict:
    try:
        return jwt.decode(token, _jwt_secret(), algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid session token")


# ── Opaque tokens (magic links, email verification) ──────────────────────────

import hashlib


def mint_opaque_token(num_bytes: int = 32) -> tuple[str, str]:
    """Returns (raw, hashed). Store hashed; email the raw value."""
    raw = secrets.token_urlsafe(num_bytes)
    hashed = hashlib.sha256(raw.encode()).hexdigest()
    return raw, hashed


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


# ── FastAPI dependencies ─────────────────────────────────────────────────────


async def _bearer_token(authorization: Annotated[str | None, Header()] = None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token")
    return authorization.split(" ", 1)[1]


async def current_user(
    token: Annotated[str, Depends(_bearer_token)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> models.User:
    claims = decode_session_jwt(token)
    try:
        user_id = UUID(claims["sub"])
    except (KeyError, ValueError):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Malformed token subject")

    result = await db.execute(select(models.User).where(models.User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User no longer exists")
    return user


async def current_org(
    user: Annotated[models.User, Depends(current_user)],
    token: Annotated[str, Depends(_bearer_token)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> models.Organization:
    """Returns the org claimed in the JWT — falls back to user's primary org."""
    claims = decode_session_jwt(token)
    org_id_raw = claims.get("org_id")

    if org_id_raw:
        org_id = UUID(org_id_raw)
        result = await db.execute(
            select(models.Organization)
            .join(models.OrgMember, models.OrgMember.org_id == models.Organization.id)
            .where(
                models.Organization.id == org_id,
                models.OrgMember.user_id == user.id,
            )
        )
        org = result.scalar_one_or_none()
        if org:
            return org

    # Fallback: first org the user belongs to
    result = await db.execute(
        select(models.Organization)
        .join(models.OrgMember, models.OrgMember.org_id == models.Organization.id)
        .where(models.OrgMember.user_id == user.id)
        .order_by(models.Organization.created_at.asc())
        .limit(1)
    )
    org = result.scalar_one_or_none()
    if not org:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "No organization for user")
    return org


__all__ = [
    "current_org",
    "current_user",
    "decode_session_jwt",
    "hash_password",
    "hash_token",
    "mint_opaque_token",
    "mint_session_jwt",
    "verify_password",
]
