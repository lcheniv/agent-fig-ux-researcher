"""
User + organization onboarding logic.

Every signup creates: a User, a personal Organization owned by that user
(with auto-generated slug), an OrgMember row tying them together as OWNER,
and a free-tier Subscription row.

Slugs are generated from the email local-part with a numeric suffix on
conflict — slug is global-unique in the schema.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from agents.saas import models
from agents.saas.auth import hash_password, hash_token, mint_opaque_token


# ── Slugs ────────────────────────────────────────────────────────────────────


_SLUG_RE = re.compile(r"[^a-z0-9]+")


def _slugify(text: str) -> str:
    base = _SLUG_RE.sub("-", text.lower()).strip("-")
    return base[:60] or "org"


async def _unique_org_slug(db: AsyncSession, seed: str) -> str:
    base = _slugify(seed)
    slug = base
    for n in range(1, 1000):
        existing = await db.execute(
            select(models.Organization.id).where(models.Organization.slug == slug)
        )
        if not existing.scalar_one_or_none():
            return slug
        slug = f"{base}-{n}"
    raise RuntimeError("Could not allocate a unique org slug")


# ── Signup ───────────────────────────────────────────────────────────────────


async def signup_user(
    db: AsyncSession,
    *,
    email: str,
    name: str | None,
    password: str | None,
    google_sub: str | None = None,
) -> tuple[models.User, models.Organization]:
    """Create a fresh user + their personal org. Raises ValueError on conflict."""
    email_norm = email.strip().lower()
    if not email_norm or "@" not in email_norm:
        raise ValueError("Invalid email address")
    if password is not None and len(password) < 8:
        raise ValueError("Password must be at least 8 characters")
    if not password and not google_sub:
        raise ValueError("Either a password or Google identity is required")

    user = models.User(
        email=email_norm,
        name=name,
        password_hash=hash_password(password) if password else None,
        google_sub=google_sub,
        email_verified_at=datetime.now(timezone.utc) if google_sub else None,
    )
    db.add(user)
    try:
        await db.flush()
    except IntegrityError as e:
        raise ValueError("An account with that email already exists") from e

    seed = name or email_norm.split("@", 1)[0]
    org_slug = await _unique_org_slug(db, f"{seed}-workspace")
    org = models.Organization(
        name=f"{name or email_norm.split('@', 1)[0].title()}'s workspace",
        slug=org_slug,
        owner_user_id=user.id,
    )
    db.add(org)
    await db.flush()

    membership = models.OrgMember(user_id=user.id, org_id=org.id, role=models.OrgRole.OWNER)
    db.add(membership)
    subscription = models.Subscription(
        org_id=org.id,
        plan_tier=models.PlanTier.FREE,
        status=models.SubscriptionStatus.ACTIVE,
    )
    db.add(subscription)
    await db.flush()

    return user, org


# ── Login ────────────────────────────────────────────────────────────────────


async def find_user_by_email(db: AsyncSession, email: str) -> models.User | None:
    result = await db.execute(
        select(models.User).where(models.User.email == email.strip().lower())
    )
    return result.scalar_one_or_none()


async def find_user_by_google_sub(db: AsyncSession, google_sub: str) -> models.User | None:
    result = await db.execute(
        select(models.User).where(models.User.google_sub == google_sub)
    )
    return result.scalar_one_or_none()


async def primary_org_for(db: AsyncSession, user: models.User) -> models.Organization | None:
    result = await db.execute(
        select(models.Organization)
        .join(models.OrgMember, models.OrgMember.org_id == models.Organization.id)
        .where(models.OrgMember.user_id == user.id)
        .order_by(models.Organization.created_at.asc())
        .limit(1)
    )
    return result.scalar_one_or_none()


# ── Auth tokens (verify-email, magic-link, password-reset) ───────────────────


VERIFY_TOKEN_TTL = timedelta(hours=48)
MAGIC_TOKEN_TTL = timedelta(minutes=15)
PASSWORD_RESET_TTL = timedelta(hours=1)


async def mint_auth_token(
    db: AsyncSession,
    *,
    email: str,
    purpose: str,
    user_id: uuid.UUID | None,
    ttl: timedelta,
) -> str:
    """Mint + persist a single-use auth token. Returns the RAW token for the email body."""
    raw, hashed = mint_opaque_token()
    db.add(
        models.AuthToken(
            email=email.strip().lower(),
            user_id=user_id,
            purpose=purpose,
            token_hash=hashed,
            expires_at=datetime.now(timezone.utc) + ttl,
        )
    )
    await db.flush()
    return raw


async def consume_auth_token(
    db: AsyncSession,
    *,
    raw: str,
    purpose: str,
) -> models.AuthToken | None:
    """Look up + mark consumed in one call. Returns None if missing/expired/used."""
    hashed = hash_token(raw)
    result = await db.execute(
        select(models.AuthToken).where(
            models.AuthToken.token_hash == hashed,
            models.AuthToken.purpose == purpose,
        )
    )
    token = result.scalar_one_or_none()
    if not token:
        return None
    if token.consumed_at is not None:
        return None
    if token.expires_at < datetime.now(timezone.utc):
        return None
    token.consumed_at = datetime.now(timezone.utc)
    await db.flush()
    return token


__all__ = [
    "MAGIC_TOKEN_TTL",
    "PASSWORD_RESET_TTL",
    "VERIFY_TOKEN_TTL",
    "consume_auth_token",
    "find_user_by_email",
    "find_user_by_google_sub",
    "mint_auth_token",
    "primary_org_for",
    "signup_user",
]
