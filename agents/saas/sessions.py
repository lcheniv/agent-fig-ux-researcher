"""
SaaS session + message store — Postgres analogue of agents/interview/session_store.py.

What this module owns:
  • Creating a participant session against a project (anonymous or contact-linked)
  • Appending messages with the conductor's role conventions
  • Reading transcripts for both the participant (resume) and the owner (review)
  • Marking sessions complete + capturing optional feedback

What it deliberately does NOT own:
  • Authorization — callers pass the owning project/org explicitly. The router
    layer is responsible for proving the caller is allowed to touch this project.
  • LLM logic — every function here is plain async SQLAlchemy. The conductor
    stays the single source of truth for what to say next.

All queries scope by project_id (and most by session_id-within-project) so a
bug in the router can never leak rows across tenants.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from agents.saas import models


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _default_expiry(hours: int = 168) -> datetime:
    return _now() + timedelta(hours=hours)


# ── Create ──────────────────────────────────────────────────────────────────


async def create_session(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    language: str = "en",
    contact_id: uuid.UUID | None = None,
    participant_name: str | None = None,
    participant_role: str | None = None,
    expires_in_hours: int = 168,
) -> models.SaasSession:
    """Create a fresh participant session. message_count starts at 0."""
    session = models.SaasSession(
        project_id=project_id,
        contact_id=contact_id,
        participant_name=participant_name,
        participant_role=participant_role,
        status=models.SessionStatus.ACTIVE,
        language=language or "en",
        message_count=0,
        expires_at=_default_expiry(expires_in_hours),
    )
    db.add(session)
    await db.flush()
    return session


# ── Read ────────────────────────────────────────────────────────────────────


async def get_session(
    db: AsyncSession,
    *,
    session_id: uuid.UUID,
) -> models.SaasSession | None:
    """Look up a session by id without enforcing project scope.

    The participant only knows their session_id, so this is the lookup they
    use to resume. Callers that need project-level scoping should use
    `get_session_for_project`.
    """
    result = await db.execute(
        select(models.SaasSession).where(models.SaasSession.id == session_id)
    )
    return result.scalar_one_or_none()


async def get_session_with_project(
    db: AsyncSession,
    *,
    session_id: uuid.UUID,
) -> tuple[models.SaasSession, models.Project] | None:
    """Load a session + its parent project in one round-trip.

    Used by participant turn endpoints, which need the project config to
    build a conductor but only know the session_id.
    """
    result = await db.execute(
        select(models.SaasSession)
        .options(selectinload(models.SaasSession.project))
        .where(models.SaasSession.id == session_id)
    )
    session = result.scalar_one_or_none()
    if session is None:
        return None
    return session, session.project


async def get_session_for_project(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    session_id: uuid.UUID,
) -> models.SaasSession | None:
    """Owner-side lookup — only returns the row if it belongs to project_id."""
    result = await db.execute(
        select(models.SaasSession).where(
            models.SaasSession.id == session_id,
            models.SaasSession.project_id == project_id,
        )
    )
    return result.scalar_one_or_none()


async def get_messages(
    db: AsyncSession,
    *,
    session_id: uuid.UUID,
) -> list[models.SaasMessage]:
    """Return messages in insertion order — primary key is autoincrement int."""
    result = await db.execute(
        select(models.SaasMessage)
        .where(models.SaasMessage.session_id == session_id)
        .order_by(models.SaasMessage.id)
    )
    return list(result.scalars().all())


async def list_sessions_for_project(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    status: models.SessionStatus | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[models.SaasSession]:
    stmt = (
        select(models.SaasSession)
        .where(models.SaasSession.project_id == project_id)
        .order_by(models.SaasSession.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    if status is not None:
        stmt = stmt.where(models.SaasSession.status == status)
    result = await db.execute(stmt)
    return list(result.scalars().all())


async def count_sessions_for_project(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    status: models.SessionStatus | None = None,
) -> int:
    stmt = select(func.count(models.SaasSession.id)).where(
        models.SaasSession.project_id == project_id
    )
    if status is not None:
        stmt = stmt.where(models.SaasSession.status == status)
    result = await db.execute(stmt)
    return int(result.scalar_one() or 0)


# ── Write ───────────────────────────────────────────────────────────────────


async def append_message(
    db: AsyncSession,
    *,
    session: models.SaasSession,
    role: str,
    content: str,
    theme_tags: list[str] | None = None,
) -> models.SaasMessage:
    """Append one message and bump the parent session's counter.

    `role` follows the conductor's convention: 'assistant' (the bot) or 'user'
    (the participant). We persist exactly what the conductor sees so resumes
    are byte-faithful to the original turn.
    """
    if role not in ("assistant", "user"):
        raise ValueError(f"Invalid message role: {role!r}")

    message = models.SaasMessage(
        session_id=session.id,
        role=role,
        content=content,
        theme_tags_json=theme_tags,
    )
    db.add(message)
    session.message_count += 1
    await db.flush()
    return message


async def update_participant_identity(
    db: AsyncSession,
    *,
    session: models.SaasSession,
    name: str | None = None,
    role: str | None = None,
) -> None:
    """Persist participant name/role once the conductor has extracted them.

    Only fills empty fields — once set, the first answer wins. Avoids the
    conductor's later guesses overwriting an early, confident match.
    """
    if name and not session.participant_name:
        session.participant_name = name.strip()[:120]
    if role and not session.participant_role:
        session.participant_role = role.strip()[:120]
    await db.flush()


async def complete_session(
    db: AsyncSession,
    *,
    session: models.SaasSession,
    summary: str | None = None,
    rating: int | None = None,
    feedback_text: str | None = None,
) -> None:
    """Mark the session COMPLETE and capture optional feedback."""
    session.status = models.SessionStatus.COMPLETE
    session.completed_at = _now()
    if summary is not None:
        session.transcript_summary = summary
    if rating is not None:
        session.feedback_rating = max(1, min(5, int(rating)))
    if feedback_text is not None:
        session.feedback_text = feedback_text.strip()[:4000] or None
    await db.flush()


# ── Conductor bridge ────────────────────────────────────────────────────────


def to_conductor_messages(messages: list[models.SaasMessage]) -> list[dict]:
    """Translate stored rows into the format the conductor's next_turn expects.

    The conductor uses {'role': 'agent'|'participant', 'content': str}. We
    store the OpenAI-style 'assistant'/'user' for portability with the
    transcript viewer; this is the only place that maps between them.
    """
    role_map = {"assistant": "agent", "user": "participant"}
    return [
        {"role": role_map.get(m.role, m.role), "content": m.content}
        for m in messages
    ]


__all__ = [
    "append_message",
    "complete_session",
    "count_sessions_for_project",
    "create_session",
    "get_messages",
    "get_session",
    "get_session_for_project",
    "get_session_with_project",
    "list_sessions_for_project",
    "to_conductor_messages",
    "update_participant_identity",
]
