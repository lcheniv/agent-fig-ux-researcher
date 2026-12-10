"""
Auth unit tests — exercise password hashing, JWT mint/verify, and opaque
token mint/hash without needing a database.

These run in CI without DATABASE_URL set.
"""

from __future__ import annotations

import os
import uuid

import pytest


@pytest.fixture(autouse=True)
def _jwt_secret_env(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "test-secret-do-not-use-in-prod")


def test_password_hash_roundtrip():
    from agents.saas.auth import hash_password, verify_password

    h = hash_password("hunter2-correct-horse")
    assert verify_password(h, "hunter2-correct-horse") is True
    assert verify_password(h, "wrong-password") is False


def test_jwt_roundtrip():
    from agents.saas.auth import decode_session_jwt, mint_session_jwt

    user_id = uuid.uuid4()
    org_id = uuid.uuid4()
    token = mint_session_jwt(user_id=user_id, org_id=org_id, email="a@b.c")

    claims = decode_session_jwt(token)
    assert claims["sub"] == str(user_id)
    assert claims["org_id"] == str(org_id)
    assert claims["email"] == "a@b.c"


def test_jwt_rejects_tampered_token():
    from fastapi import HTTPException

    from agents.saas.auth import decode_session_jwt, mint_session_jwt

    token = mint_session_jwt(user_id=uuid.uuid4(), org_id=None, email="x@y.z")
    tampered = token[:-4] + "AAAA"
    with pytest.raises(HTTPException):
        decode_session_jwt(tampered)


def test_opaque_tokens_are_url_safe_and_distinct():
    from agents.saas.auth import hash_token, mint_opaque_token

    raw1, hashed1 = mint_opaque_token()
    raw2, hashed2 = mint_opaque_token()
    assert raw1 != raw2
    assert hashed1 != hashed2
    assert hash_token(raw1) == hashed1
    # URL-safe: no spaces, no +, no /
    for ch in raw1:
        assert ch.isalnum() or ch in "-_"


def test_models_import_and_register_tables():
    from agents.saas import models
    from agents.saas.db import Base

    expected = {
        "users",
        "organizations",
        "org_members",
        "projects",
        "contacts",
        "saas_sessions",
        "saas_messages",
        "invitations",
        "saas_insights",
        "saas_synthesis_reports",
        "subscriptions",
        "usage_events",
        "api_keys",
        "auth_tokens",
    }
    assert expected <= set(Base.metadata.tables.keys())
    # Sanity: every expected table has at least one column
    for name in expected:
        assert Base.metadata.tables[name].columns


def test_auth_router_endpoints_exposed():
    from api.saas.auth_router import router

    paths = {(r.path, frozenset(r.methods or [])) for r in router.routes}
    assert ("/signup", frozenset({"POST"})) in paths
    assert ("/login", frozenset({"POST"})) in paths
    assert ("/magic", frozenset({"POST"})) in paths
    assert ("/verify", frozenset({"GET"})) in paths
    assert ("/oauth/google", frozenset({"POST"})) in paths
    assert ("/me", frozenset({"GET"})) in paths
    assert ("/logout", frozenset({"POST"})) in paths
