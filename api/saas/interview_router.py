"""
Public participant runtime — the URLs you actually share with people.

Every endpoint here is unauthenticated by design: participants don't have
accounts. Authorization is replaced by knowledge of either:

  • An (org_slug, project_slug) pair — used to start a new session. Both
    pieces are needed, and the project must not be ARCHIVED.
  • A session_id (UUIDv4, ~122 bits of entropy) — used for everything once
    a session exists: send a turn, resume, complete.

The owner-side (authenticated) views of these same sessions live in
api/saas/projects_router.py.

Why a single shared conductor:
  agents/interview/conductor.py is stateless — we instantiate it per-turn
  from the project's stored config. Zero new ML code; this router is just
  HTTP plumbing + persistence.

SSE protocol matches api/interview_router.py exactly so the participant
chat UI is one component shared between single-tenant and SaaS surfaces:
  data: {"type":"chunk","content":"..."}\\n\\n   (one per ~3 words)
  data: {"type":"done","should_close":bool,"question_number":int,
         "options":[...],"session_id":"..."}\\n\\n
"""

from __future__ import annotations

import asyncio
import json
import os
import uuid
from collections.abc import AsyncGenerator
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from agents.interview.conductor import InterviewConductor
from agents.saas import invitations, models, projects, sessions
from agents.saas.db import get_session
from agents.shared.llm import ModelTier
from agents.shared.log import get_logger
from agents.shared.ratelimit import limiter

router = APIRouter(tags=["saas-interview"])
logger = get_logger("saas.interview_router")


# Which LLM tier the conductor uses. "standard" = Claude Sonnet (best tone for
# interviews). Set SAAS_CONDUCTOR_TIER=deep (Gemini Pro) or fast (Gemini Flash)
# to trade quality for cost. See agents/shared/llm.py for the tier map.
_CONDUCTOR_TIER = ModelTier(os.getenv("SAAS_CONDUCTOR_TIER", "standard").lower())


# ── Schemas ──────────────────────────────────────────────────────────────────


class LandingResponse(BaseModel):
    """What the participant sees before clicking "Start"."""

    project_slug: str
    org_slug: str
    project_name: str
    agent_display_name: str
    intro_message: str
    language_default: str
    brand_logo_url: str | None
    brand_accent_hex: str | None
    estimated_minutes: int
    participant_name: str | None = None  # populated when arriving via a valid invite


class StartRequest(BaseModel):
    language: str = Field(default="en", max_length=8)
    consent_accepted: bool = False
    invite_token: str | None = None  # optional — links the session to a Contact


class StartResponse(BaseModel):
    session_id: uuid.UUID
    opening_message: str
    estimated_minutes: int


class MessageRequest(BaseModel):
    session_id: uuid.UUID
    content: str = Field(min_length=1, max_length=4000)
    force_continue: bool = False
    language: str = Field(default="en", max_length=8)


class ResumeResponse(BaseModel):
    session_id: uuid.UUID
    project_slug: str
    org_slug: str
    project_name: str
    agent_display_name: str
    status: str
    language: str
    messages: list[dict]
    brand_logo_url: str | None = None
    brand_accent_hex: str | None = None


class CompleteRequest(BaseModel):
    session_id: uuid.UUID
    rating: int | None = Field(default=None, ge=1, le=5)
    feedback_text: str | None = Field(default=None, max_length=4000)


class OkResponse(BaseModel):
    ok: bool = True


# ── Helpers ──────────────────────────────────────────────────────────────────


async def _load_public_project(
    db: AsyncSession,
    org_slug: str,
    project_slug: str,
) -> models.Project:
    """Resolve (org_slug, project_slug) → Project, scoped to non-archived only.

    We join via Organization rather than letting the caller pass an org_id —
    the participant only has the public URL pieces.
    """
    result = await db.execute(
        select(models.Project)
        .join(models.Organization, models.Project.org_id == models.Organization.id)
        .where(
            models.Organization.slug == org_slug,
            models.Project.slug == project_slug,
            models.Project.status != models.ProjectStatus.ARCHIVED,
        )
    )
    project = result.scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=404, detail="Project not found")
    return project


async def _load_active_session(
    db: AsyncSession,
    session_id: uuid.UUID,
) -> tuple[models.SaasSession, models.Project]:
    """Load a session that's safe to act on (ACTIVE only).

    Resolves into 410 Gone for complete/expired sessions so the frontend can
    distinguish "you finished already" from "this link is wrong."
    """
    pair = await sessions.get_session_with_project(db, session_id=session_id)
    if pair is None:
        raise HTTPException(status_code=404, detail="Session not found")
    session, project = pair
    if session.status == models.SessionStatus.COMPLETE:
        raise HTTPException(status_code=410, detail="Session is already complete")
    if session.status == models.SessionStatus.EXPIRED:
        raise HTTPException(status_code=410, detail="Session has expired")
    if session.status != models.SessionStatus.ACTIVE:
        raise HTTPException(status_code=400, detail="Session is not active")
    return session, project


DBSession = Annotated[AsyncSession, Depends(get_session)]


# ── Public endpoints ─────────────────────────────────────────────────────────
#
# Route order matters: specific `/sessions/{id}` paths MUST register before the
# catch-all `/{org_slug}/{project_slug}` paths. FastAPI matches in registration
# order, and `/sessions/<uuid>` would otherwise bind to (org_slug="sessions",
# project_slug="<uuid>") and 404 with "Project not found".


@router.get("/sessions/{session_id}", response_model=ResumeResponse)
@limiter.limit("60/minute")
async def resume(
    request: Request,
    response: Response,
    session_id: uuid.UUID,
    db: DBSession,
) -> ResumeResponse:
    """Rehydrate a participant's chat — they reopened the link in a new tab."""
    pair = await sessions.get_session_with_project(db, session_id=session_id)
    if pair is None:
        raise HTTPException(status_code=404, detail="Session not found")
    session, project = pair

    # We need the org_slug for the URL/back-link; load it explicitly.
    org_row = await db.execute(
        select(models.Organization.slug).where(models.Organization.id == project.org_id)
    )
    org_slug = org_row.scalar_one()

    msg_rows = await sessions.get_messages(db, session_id=session_id)
    return ResumeResponse(
        session_id=session.id,
        project_slug=project.slug,
        org_slug=org_slug,
        project_name=project.name,
        agent_display_name=project.agent_display_name,
        status=session.status.value,
        language=session.language,
        brand_logo_url=project.brand_logo_url,
        brand_accent_hex=project.brand_accent_hex,
        messages=[
            {
                "role": m.role,
                "content": m.content,
                "created_at": m.created_at.isoformat(),
            }
            for m in msg_rows
        ],
    )


@router.post("/sessions/{session_id}/message")
@limiter.limit("20/minute;200/hour")
async def message(
    request: Request,
    response: Response,
    session_id: uuid.UUID,
    payload: MessageRequest,
    db: DBSession,
) -> StreamingResponse:
    """One turn: persist the user message, ask the conductor, stream the reply.

    Body session_id MUST match the path session_id — paranoia against a
    misbuilt frontend sending the wrong one.
    """
    if payload.session_id != session_id:
        raise HTTPException(status_code=400, detail="session_id mismatch")

    session, project = await _load_active_session(db, session_id)

    # Persist the participant turn FIRST. If the LLM blows up we delete it
    # below so the user can retry without seeing a phantom message.
    await sessions.append_message(
        db, session=session, role="user", content=payload.content
    )

    msg_rows = await sessions.get_messages(db, session_id=session_id)
    question_count = sum(1 for m in msg_rows if m.role == "user")

    # Snapshot what the conductor needs before commit — the transaction
    # commits on dependency exit, so we read everything off the in-memory
    # session here while the row is still attached.
    config = projects.to_interview_config(project)
    conductor = InterviewConductor(config=config, model_tier=_CONDUCTOR_TIER)
    conductor_messages = sessions.to_conductor_messages(msg_rows)
    participant_name = session.participant_name
    participant_role = session.participant_role
    language = payload.language or session.language

    loop = asyncio.get_event_loop()

    def _run_conductor():
        return conductor.next_turn(
            messages=conductor_messages,
            participant_role=participant_role,
            question_count=question_count,
            participant_name=participant_name,
            force_continue=payload.force_continue,
            language=language,
        )

    try:
        response = await loop.run_in_executor(None, _run_conductor)
    except Exception as e:
        logger.error("Conductor failed for SaaS session %s: %s", session_id, e)
        # Drop the orphan user message so retry doesn't double-record it.
        await db.delete(msg_rows[-1])
        await db.flush()
        err = str(e).lower()
        if "credit" in err or "billing" in err:
            detail = "Our AI service is temporarily unavailable. Please try again shortly."
        elif "rate" in err and "limit" in err:
            detail = "We're seeing heavy load right now — please wait a moment and try again."
        else:
            detail = "Something went wrong on our end. Please try again."
        raise HTTPException(status_code=503, detail=detail) from e

    if response.detected_name or response.detected_role:
        await sessions.update_participant_identity(
            db,
            session=session,
            name=response.detected_name,
            role=response.detected_role,
        )

    await sessions.append_message(
        db, session=session, role="assistant", content=response.message
    )

    # SSE — typed-out reply for the natural chat feel, terminal `done` carries metadata.
    sid = str(session.id)
    done_payload = {
        "type": "done",
        "should_close": response.should_close,
        "question_number": response.question_number,
        "options": response.options,
        "session_id": sid,
    }

    async def event_stream() -> AsyncGenerator[str, None]:
        words = response.message.split(" ")
        chunk_size = 3
        for i in range(0, len(words), chunk_size):
            chunk = " ".join(words[i : i + chunk_size])
            if i + chunk_size < len(words):
                chunk += " "
            yield f"data: {json.dumps({'type': 'chunk', 'content': chunk})}\n\n"
            await asyncio.sleep(0.03)
        yield f"data: {json.dumps(done_payload)}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",  # Disable nginx buffering for live SSE.
        },
    )


@router.post("/sessions/{session_id}/complete", response_model=OkResponse, status_code=status.HTTP_200_OK)
@limiter.limit("10/minute")
async def complete(
    request: Request,
    response: Response,
    session_id: uuid.UUID,
    payload: CompleteRequest,
    db: DBSession,
) -> OkResponse:
    """Participant clicks 'Submit' — finalize + capture optional feedback."""
    if payload.session_id != session_id:
        raise HTTPException(status_code=400, detail="session_id mismatch")
    session = await sessions.get_session(db, session_id=session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.status == models.SessionStatus.COMPLETE:
        return OkResponse()  # idempotent
    await sessions.complete_session(
        db,
        session=session,
        rating=payload.rating,
        feedback_text=payload.feedback_text,
    )
    return OkResponse()


@router.get("/{org_slug}/{project_slug}", response_model=LandingResponse)
@limiter.limit("60/minute")
async def landing(
    request: Request,
    response: Response,
    org_slug: str,
    project_slug: str,
    db: DBSession,
    invite: str | None = None,
) -> LandingResponse:
    """Pre-session info the participant sees on the public URL.

    If an `invite` query param is present and resolves to a non-expired,
    non-revoked invitation for this project, we mark it as opened (first
    touch only) and personalize the response with the contact's name. An
    invalid/expired invite is silently ignored — the page still loads so
    forwarded links don't become dead ends.
    """
    project = await _load_public_project(db, org_slug, project_slug)

    participant_name: str | None = None
    if invite:
        invitation = await invitations.find_invitation_by_token(
            db, raw_token=invite, project_id=project.id,
        )
        if invitation is not None:
            await invitations.mark_opened(db, invitation=invitation)
            if invitation.contact_id is not None:
                contact = await db.get(models.Contact, invitation.contact_id)
                if contact is not None and contact.deleted_at is None:
                    participant_name = (contact.name or "").strip() or None

    return LandingResponse(
        project_slug=project.slug,
        org_slug=org_slug,
        project_name=project.name,
        agent_display_name=project.agent_display_name,
        intro_message=project.intro_message,
        language_default=project.language_default,
        brand_logo_url=project.brand_logo_url,
        brand_accent_hex=project.brand_accent_hex,
        estimated_minutes=project.session_duration_minutes,
        participant_name=participant_name,
    )


@router.post("/{org_slug}/{project_slug}/start", response_model=StartResponse)
@limiter.limit("5/minute;30/hour")
async def start(
    request: Request,
    response: Response,
    org_slug: str,
    project_slug: str,
    payload: StartRequest,
    db: DBSession,
) -> StartResponse:
    """Create a session + persist the opening agent message.

    The opening message is template-rendered (no LLM call) so this endpoint
    is fast and deterministic. The first real LLM call happens when the
    participant POSTs their first reply.
    """
    if not payload.consent_accepted:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Consent required before starting an interview.",
        )

    project = await _load_public_project(db, org_slug, project_slug)
    config = projects.to_interview_config(project)
    conductor = InterviewConductor(config=config, model_tier=_CONDUCTOR_TIER)

    # If they arrived via an invite, resolve it before creating the session so
    # we can link contact_id and short-circuit on a bad/expired token.
    invitation: models.Invitation | None = None
    contact: models.Contact | None = None
    if payload.invite_token:
        invitation = await invitations.find_invitation_by_token(
            db, raw_token=payload.invite_token, project_id=project.id,
        )
        if invitation is None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                "This invitation link has expired or been revoked.",
            )
        if invitation.contact_id is not None:
            contact = await db.get(models.Contact, invitation.contact_id)

    session = await sessions.create_session(
        db,
        project_id=project.id,
        language=payload.language or project.language_default,
    )
    # Persist the consent timestamp for research-ethics + GDPR audit trail.
    session.consent_accepted_at = datetime.now(timezone.utc)
    if contact is not None and contact.deleted_at is None:
        session.contact_id = contact.id
        session.participant_name = contact.name
        session.participant_role = contact.role
        contact.status = models.ContactStatus.STARTED

    if invitation is not None:
        await invitations.mark_started(db, invitation=invitation, session_id=session.id)

    opening = conductor.opening_message()
    await sessions.append_message(db, session=session, role="assistant", content=opening)
    return StartResponse(
        session_id=session.id,
        opening_message=opening,
        estimated_minutes=project.session_duration_minutes,
    )
