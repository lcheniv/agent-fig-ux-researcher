"""
SaaS database — async SQLAlchemy 2.0 + Postgres.

Connection sourced from DATABASE_URL. We support two URL shapes:
  postgresql://user:pass@host/db          → async driver injected (asyncpg)
  postgresql+asyncpg://user:pass@host/db  → used as-is

For local dev without Postgres you can point at a local instance or a Neon
branch. Production runs on Neon serverless Postgres.
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from typing import Any

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    """Declarative base for all SaaS ORM models."""


_engine: AsyncEngine | None = None
_sessionmaker: async_sessionmaker[AsyncSession] | None = None


def _resolve_url(raw: str) -> str:
    """Normalize a Postgres URL to the asyncpg driver."""
    if raw.startswith("postgres://"):
        raw = "postgresql://" + raw[len("postgres://") :]
    if raw.startswith("postgresql://"):
        raw = "postgresql+asyncpg://" + raw[len("postgresql://") :]
    return raw


def database_url() -> str:
    url = os.getenv("DATABASE_URL")
    if not url:
        raise RuntimeError(
            "DATABASE_URL is not set. Point it at a Postgres instance "
            "(local or Neon) before booting the SaaS layer."
        )
    return _resolve_url(url)


def get_engine() -> AsyncEngine:
    global _engine, _sessionmaker
    if _engine is None:
        _engine = create_async_engine(
            database_url(),
            pool_pre_ping=True,
            pool_size=int(os.getenv("DATABASE_POOL_SIZE", "5")),
            max_overflow=int(os.getenv("DATABASE_POOL_OVERFLOW", "5")),
            echo=os.getenv("DATABASE_ECHO", "false").lower() == "true",
        )
        _sessionmaker = async_sessionmaker(
            _engine, expire_on_commit=False, class_=AsyncSession
        )
    return _engine


def get_sessionmaker() -> async_sessionmaker[AsyncSession]:
    if _sessionmaker is None:
        get_engine()
    assert _sessionmaker is not None
    return _sessionmaker


async def get_session() -> AsyncIterator[AsyncSession]:
    """FastAPI dependency — yields a session, commits on exit, rolls back on error."""
    sm = get_sessionmaker()
    async with sm() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


def is_configured() -> bool:
    """True if DATABASE_URL is present — used to gate router mounting."""
    return bool(os.getenv("DATABASE_URL"))


__all__ = [
    "Base",
    "database_url",
    "get_engine",
    "get_session",
    "get_sessionmaker",
    "is_configured",
]
