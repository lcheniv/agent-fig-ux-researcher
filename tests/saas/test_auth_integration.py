"""
Auth integration tests — require DATABASE_URL pointing at a Postgres instance
(local docker, or a Neon branch dedicated to tests).

Skipped automatically if DATABASE_URL is unset, so CI without DB stays green.

Run locally once Neon is provisioned:
    DATABASE_URL=postgresql://... uv run alembic upgrade head
    DATABASE_URL=postgresql://... JWT_SECRET=test uv run pytest tests/saas/test_auth_integration.py
"""

from __future__ import annotations

import os
import uuid

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text

pytestmark = pytest.mark.skipif(
    not os.getenv("DATABASE_URL"),
    reason="DATABASE_URL not set — skipping live Postgres integration tests",
)


@pytest_asyncio.fixture
async def client(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "test-secret-do-not-use-in-prod")
    monkeypatch.setenv("RESEND_API_KEY", "")  # dev-log mode
    from agents.saas.db import get_engine
    from api.saas.auth_router import router

    from fastapi import FastAPI

    app = FastAPI()
    app.include_router(router, prefix="/api/saas/auth")

    # Truncate test data
    engine = get_engine()
    async with engine.begin() as conn:
        for table in (
            "auth_tokens", "saas_messages", "saas_sessions", "invitations",
            "contacts", "subscriptions", "org_members", "projects",
            "organizations", "users",
        ):
            await conn.execute(text(f"TRUNCATE TABLE {table} CASCADE"))

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def test_signup_then_login(client: AsyncClient):
    email = f"smoke-{uuid.uuid4().hex[:8]}@example.com"
    signup_resp = await client.post(
        "/api/saas/auth/signup",
        json={"email": email, "password": "correcthorse-battery-staple", "name": "Smoke Tester"},
    )
    assert signup_resp.status_code == 201, signup_resp.text
    signup_body = signup_resp.json()
    assert signup_body["token"]
    assert signup_body["user"]["email"] == email
    assert signup_body["user"]["email_verified"] is False
    assert signup_body["org"]["slug"]

    me_resp = await client.get(
        "/api/saas/auth/me",
        headers={"Authorization": f"Bearer {signup_body['token']}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["user"]["email"] == email

    login_resp = await client.post(
        "/api/saas/auth/login",
        json={"email": email, "password": "correcthorse-battery-staple"},
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["user"]["email"] == email


async def test_login_wrong_password_returns_401(client: AsyncClient):
    email = f"smoke-{uuid.uuid4().hex[:8]}@example.com"
    await client.post(
        "/api/saas/auth/signup",
        json={"email": email, "password": "first-password-1234", "name": None},
    )
    resp = await client.post(
        "/api/saas/auth/login",
        json={"email": email, "password": "wrong-password-xxxxx"},
    )
    assert resp.status_code == 401


async def test_magic_link_flow_marks_email_verified(client: AsyncClient):
    """Mint a magic link, fish the raw token out of auth_tokens, verify it."""
    email = f"smoke-{uuid.uuid4().hex[:8]}@example.com"
    signup_resp = await client.post(
        "/api/saas/auth/signup",
        json={"email": email, "password": "init-password-1234", "name": None},
    )
    assert signup_resp.status_code == 201

    # We can't read the email in test — but we can re-mint a magic-link token
    # via the API + look up the *raw* token from a helper.
    from agents.saas.db import get_sessionmaker
    from agents.saas.users import (
        VERIFY_TOKEN_TTL,
        find_user_by_email,
        mint_auth_token,
    )

    sm = get_sessionmaker()
    async with sm() as db:
        user = await find_user_by_email(db, email)
        assert user is not None
        raw = await mint_auth_token(
            db, email=email, purpose="verify_email",
            user_id=user.id, ttl=VERIFY_TOKEN_TTL,
        )
        await db.commit()

    resp = await client.get(
        "/api/saas/auth/verify",
        params={"token": raw, "purpose": "verify_email"},
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["user"]["email_verified"] is True

    # Token is single-use
    resp2 = await client.get(
        "/api/saas/auth/verify",
        params={"token": raw, "purpose": "verify_email"},
    )
    assert resp2.status_code == 400
