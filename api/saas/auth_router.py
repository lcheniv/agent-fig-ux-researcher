"""
SaaS auth endpoints.

  POST /api/saas/auth/signup           — create user + personal org, send verify email
  POST /api/saas/auth/login            — verify password, return session JWT
  POST /api/saas/auth/magic            — email a magic-link token
  GET  /api/saas/auth/verify           — consume verify-email or magic-link token
  POST /api/saas/auth/oauth/google     — exchange a Google id_token for a session
  GET  /api/saas/auth/me               — return current user + org
  POST /api/saas/auth/logout           — no-op (JWT is stateless; Next.js clears its cookie)
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.ext.asyncio import AsyncSession

from agents.saas import models
from agents.saas.auth import (
    current_user,
    hash_password,
    mint_session_jwt,
    verify_password,
)
from agents.saas.db import get_session
from agents.saas.emailer import EmailMessage, send_email
from agents.saas.users import (
    MAGIC_TOKEN_TTL,
    PASSWORD_RESET_TTL,
    VERIFY_TOKEN_TTL,
    consume_auth_token,
    find_user_by_email,
    find_user_by_google_sub,
    mint_auth_token,
    primary_org_for,
    signup_user,
)
from agents.shared.log import get_logger
from agents.shared.ratelimit import limiter

router = APIRouter(tags=["saas-auth"])
logger = get_logger("saas.auth_router")


# ── Schemas ──────────────────────────────────────────────────────────────────


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str | None = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class MagicLinkRequest(BaseModel):
    email: EmailStr


class PasswordResetRequest(BaseModel):
    email: EmailStr


class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)


class GoogleOAuthRequest(BaseModel):
    id_token: str
    email: EmailStr
    name: str | None = None
    google_sub: str


class SessionResponse(BaseModel):
    token: str
    user: dict
    org: dict


class MeResponse(BaseModel):
    user: dict
    org: dict | None


# ── Helpers ──────────────────────────────────────────────────────────────────


def _public_base_url() -> str:
    return os.getenv("PUBLIC_WEB_URL", "http://localhost:3000").rstrip("/")


def _user_payload(user: models.User) -> dict:
    return {
        "id": str(user.id),
        "email": user.email,
        "name": user.name,
        "email_verified": user.email_verified_at is not None,
    }


def _org_payload(org: models.Organization) -> dict:
    return {
        "id": str(org.id),
        "name": org.name,
        "slug": org.slug,
        "plan_tier": org.plan_tier.value,
    }


def _build_session(user: models.User, org: models.Organization | None) -> SessionResponse:
    org_id = org.id if org else None
    token = mint_session_jwt(user_id=user.id, org_id=org_id, email=user.email)
    return SessionResponse(
        token=token,
        user=_user_payload(user),
        org=_org_payload(org) if org else {},
    )


async def _send_verify_email(email: str, raw_token: str) -> None:
    base = _public_base_url()
    link = f"{base}/verify?token={raw_token}&purpose=verify_email"
    send_email(EmailMessage(
        to=email,
        subject="Confirm your Nanodwarf account",
        text=(
            "Welcome to Nanodwarf.\n\n"
            f"Confirm your email to activate your account:\n{link}\n\n"
            "This link expires in 48 hours. If you didn't sign up, ignore this email."
        ),
    ))


async def _send_magic_link(email: str, raw_token: str) -> None:
    base = _public_base_url()
    link = f"{base}/verify?token={raw_token}&purpose=magic_link"
    send_email(EmailMessage(
        to=email,
        subject="Your Nanodwarf sign-in link",
        text=(
            "Tap the link below to sign in. It expires in 15 minutes and "
            f"can only be used once.\n\n{link}"
        ),
    ))


async def _send_password_reset(email: str, raw_token: str) -> None:
    base = _public_base_url()
    link = f"{base}/reset?token={raw_token}"
    send_email(EmailMessage(
        to=email,
        subject="Reset your Nanodwarf password",
        text=(
            "You asked to reset your password. Tap the link below to set a new "
            "one. It expires in 1 hour and can only be used once.\n\n"
            f"{link}\n\n"
            "If you didn't ask for this, you can ignore this email. Your password "
            "won't change."
        ),
    ))


# ── Endpoints ────────────────────────────────────────────────────────────────


@router.post("/signup", response_model=SessionResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit("5/minute;30/hour")
async def signup(
    request: Request,
    response: Response,
    payload: SignupRequest,
    db: Annotated[AsyncSession, Depends(get_session)],
) -> SessionResponse:
    try:
        user, org = await signup_user(
            db,
            email=payload.email,
            name=payload.name,
            password=payload.password,
        )
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))

    raw = await mint_auth_token(
        db, email=user.email, purpose="verify_email",
        user_id=user.id, ttl=VERIFY_TOKEN_TTL,
    )
    await _send_verify_email(user.email, raw)
    return _build_session(user, org)


@router.post("/login", response_model=SessionResponse)
@limiter.limit("10/minute;100/hour")
async def login(
    request: Request,
    response: Response,
    payload: LoginRequest,
    db: Annotated[AsyncSession, Depends(get_session)],
) -> SessionResponse:
    user = await find_user_by_email(db, payload.email)
    if not user or not user.password_hash or not verify_password(user.password_hash, payload.password):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")

    user.last_login_at = datetime.now(timezone.utc)
    org = await primary_org_for(db, user)
    return _build_session(user, org)


@router.post("/magic", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("5/minute;30/hour")
async def request_magic_link(
    request: Request,
    response: Response,
    payload: MagicLinkRequest,
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict:
    user = await find_user_by_email(db, payload.email)
    if user:
        raw = await mint_auth_token(
            db, email=user.email, purpose="magic_link",
            user_id=user.id, ttl=MAGIC_TOKEN_TTL,
        )
        await _send_magic_link(user.email, raw)
    # Always return 202 regardless — never leak whether the email exists.
    return {"status": "accepted"}


@router.post("/verify/resend", status_code=status.HTTP_202_ACCEPTED)
async def resend_verification_email(
    user: Annotated[models.User, Depends(current_user)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict:
    """Mint a fresh verify-email token and email it. Used by the post-signup
    banner so users whose original verify link expired (or never sent due to
    misconfigured email) can recover without re-creating their account.
    """
    if user.email_verified_at is not None:
        return {"status": "already_verified"}
    raw = await mint_auth_token(
        db, email=user.email, purpose="verify_email",
        user_id=user.id, ttl=VERIFY_TOKEN_TTL,
    )
    await _send_verify_email(user.email, raw)
    return {"status": "accepted"}


@router.post("/reset", status_code=status.HTTP_202_ACCEPTED)
@limiter.limit("5/minute;30/hour")
async def request_password_reset(
    request: Request,
    response: Response,
    payload: PasswordResetRequest,
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict:
    """Send a password-reset link if the email belongs to a real user.

    Always responds 202 so callers can't probe for valid emails.
    """
    user = await find_user_by_email(db, payload.email)
    if user:
        raw = await mint_auth_token(
            db, email=user.email, purpose="password_reset",
            user_id=user.id, ttl=PASSWORD_RESET_TTL,
        )
        await _send_password_reset(user.email, raw)
    return {"status": "accepted"}


@router.post("/reset/confirm", response_model=SessionResponse)
@limiter.limit("10/minute;50/hour")
async def confirm_password_reset(
    request: Request,
    response: Response,
    payload: PasswordResetConfirm,
    db: Annotated[AsyncSession, Depends(get_session)],
) -> SessionResponse:
    """Consume the reset token, set the new password, and return a session JWT
    so the user is logged in immediately on the post-reset screen.
    """
    auth_token = await consume_auth_token(db, raw=payload.token, purpose="password_reset")
    if not auth_token:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Link expired or already used")

    user = await find_user_by_email(db, auth_token.email)
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Account no longer exists")

    user.password_hash = hash_password(payload.new_password)
    user.last_login_at = datetime.now(timezone.utc)
    # If they reached this page from email, the email is implicitly verified.
    if user.email_verified_at is None:
        user.email_verified_at = datetime.now(timezone.utc)

    org = await primary_org_for(db, user)
    return _build_session(user, org)


@router.get("/verify", response_model=SessionResponse)
@limiter.limit("20/minute;100/hour")
async def verify_token(
    request: Request,
    response: Response,
    token: Annotated[str, Query()],
    purpose: Annotated[str, Query()],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> SessionResponse:
    if purpose not in {"verify_email", "magic_link"}:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown purpose")

    auth_token = await consume_auth_token(db, raw=token, purpose=purpose)
    if not auth_token:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Link expired or already used")

    user = await find_user_by_email(db, auth_token.email)
    if not user:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Account no longer exists")

    if purpose == "verify_email" and user.email_verified_at is None:
        user.email_verified_at = datetime.now(timezone.utc)

    user.last_login_at = datetime.now(timezone.utc)
    org = await primary_org_for(db, user)
    return _build_session(user, org)


@router.post("/oauth/google", response_model=SessionResponse)
@limiter.limit("20/minute;200/hour")
async def oauth_google(
    request: Request,
    response: Response,
    payload: GoogleOAuthRequest,
    db: Annotated[AsyncSession, Depends(get_session)],
) -> SessionResponse:
    """
    Google OAuth exchange — verify the id_token against Google's public keys,
    then create or link a user from the verified claims.

    Defense in depth: Next.js Auth.js already verifies the token before calling
    here, but this endpoint is publicly routable, so we re-verify on the server
    to reject direct POSTs from clients trying to impersonate any email. The
    body fields are advisory only; we use the verified payload from Google.
    """
    from google.auth.transport import requests as google_requests
    from google.oauth2 import id_token as google_id_token

    client_id = os.getenv("GOOGLE_CLIENT_ID")
    if not client_id:
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR,
            "Google OAuth not configured on this server",
        )

    try:
        idinfo = google_id_token.verify_oauth2_token(
            payload.id_token,
            google_requests.Request(),
            client_id,
        )
    except ValueError:
        # Invalid signature, wrong audience, expired, or otherwise tampered.
        # Generic message so we don't help attackers tune their forgeries.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid Google id_token")

    verified_sub = idinfo.get("sub")
    verified_email = (idinfo.get("email") or "").strip().lower()
    verified_name = idinfo.get("name") or payload.name
    if not verified_sub or not verified_email:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid Google id_token claims")

    user = await find_user_by_google_sub(db, verified_sub)
    if not user:
        user = await find_user_by_email(db, verified_email)
        if user and not user.google_sub:
            user.google_sub = verified_sub
            if user.email_verified_at is None:
                user.email_verified_at = datetime.now(timezone.utc)

    if not user:
        try:
            user, _ = await signup_user(
                db,
                email=verified_email,
                name=verified_name,
                password=None,
                google_sub=verified_sub,
            )
        except ValueError as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))

    user.last_login_at = datetime.now(timezone.utc)
    org = await primary_org_for(db, user)
    return _build_session(user, org)


@router.get("/me", response_model=MeResponse)
async def me(
    user: Annotated[models.User, Depends(current_user)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> MeResponse:
    org = await primary_org_for(db, user)
    return MeResponse(
        user=_user_payload(user),
        org=_org_payload(org) if org else None,
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout() -> None:
    # JWT is stateless. Next.js clears its session cookie; nothing for us to do
    # server-side. (For revocation we'd need a denylist — out of scope for v1.)
    return None
