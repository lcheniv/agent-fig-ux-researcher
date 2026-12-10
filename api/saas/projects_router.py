"""
SaaS projects endpoints.

  GET    /api/saas/projects              — list projects in current org
  POST   /api/saas/projects              — create a new project
  GET    /api/saas/projects/{slug}       — fetch by slug
  PATCH  /api/saas/projects/{slug}       — partial update
  DELETE /api/saas/projects/{slug}       — delete
  POST   /api/saas/projects/{slug}/preview
                                         — spin up an ephemeral conductor turn
                                           using the project's config. Lets
                                           users test their wizard output
                                           before sending invites.

All endpoints require a valid Bearer JWT — see agents/saas/auth.py.
Every query filters by current_org so cross-tenant access is impossible.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from agents.saas import models, projects, sessions as session_store
from agents.saas.auth import current_org, current_user
from agents.saas.db import get_session

router = APIRouter(tags=["saas-projects"])


# ── Schemas ─────────────────────────────────────────────────────────────────


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=140)
    audience_context: str = ""
    research_goals: str = ""
    participant_roles: list[str] | None = None
    intro_message: str | None = None
    agent_display_name: str = "Research Assistant"
    agent_purpose: str = ""
    language_default: str = "en"
    session_duration_minutes: int = 12
    questions_per_session: int = 10
    synthesis_framework: str = "RICE"
    brand_logo_url: str | None = None
    brand_accent_hex: str | None = None
    insight_categories: list[str] | None = None


class ProjectPatch(BaseModel):
    name: str | None = None
    audience_context: str | None = None
    research_goals: str | None = None
    participant_roles: list[str] | None = None
    intro_message: str | None = None
    agent_display_name: str | None = None
    agent_purpose: str | None = None
    language_default: str | None = None
    session_duration_minutes: int | None = None
    questions_per_session: int | None = None
    synthesis_framework: str | None = None
    brand_logo_url: str | None = None
    brand_accent_hex: str | None = None
    insight_categories: list[str] | None = None
    status: str | None = None


class PreviewTurn(BaseModel):
    role: str  # 'assistant' or 'user'
    content: str


class PreviewRequest(BaseModel):
    messages: list[PreviewTurn] = Field(default_factory=list)
    participant_role: str | None = None
    participant_name: str | None = None
    language: str = "en"


# ── Helpers ─────────────────────────────────────────────────────────────────


def _project_dto(project: models.Project) -> dict[str, Any]:
    return {
        "id": str(project.id),
        "name": project.name,
        "slug": project.slug,
        "status": models.ProjectStatus(project.status).value,  # patch sets a raw str
        "agent_display_name": project.agent_display_name,
        "agent_purpose": project.agent_purpose,
        "intro_message": project.intro_message,
        "audience_context": project.audience_context,
        "research_goals": project.research_goals,
        "participant_roles": list(project.participant_roles_json or []),
        "insight_categories": list(project.insight_categories_json or []),
        "language_default": project.language_default,
        "session_duration_minutes": project.session_duration_minutes,
        "questions_per_session": project.questions_per_session,
        "synthesis_framework": project.synthesis_framework,
        "brand_logo_url": project.brand_logo_url,
        "brand_accent_hex": project.brand_accent_hex,
        "created_at": project.created_at.isoformat(),
        "updated_at": project.updated_at.isoformat(),
    }


async def _require_project(
    db: AsyncSession,
    org: models.Organization,
    slug: str,
) -> models.Project:
    p = await projects.get_project_by_slug(db, org_id=org.id, slug=slug)
    if not p:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    return p


# ── Endpoints ───────────────────────────────────────────────────────────────


@router.get("")
async def list_projects(
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    rows = await projects.list_projects_for_org(db, org_id=org.id)
    return {"projects": [_project_dto(r) for r in rows]}


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectCreate,
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    try:
        project_input = projects.ProjectInput(
            name=payload.name,
            audience_context=payload.audience_context,
            research_goals=payload.research_goals,
            participant_roles=payload.participant_roles,
            intro_message=payload.intro_message,
            agent_display_name=payload.agent_display_name,
            agent_purpose=payload.agent_purpose,
            language_default=payload.language_default,
            session_duration_minutes=payload.session_duration_minutes,
            questions_per_session=payload.questions_per_session,
            synthesis_framework=payload.synthesis_framework,
            brand_logo_url=payload.brand_logo_url,
            brand_accent_hex=payload.brand_accent_hex,
            insight_categories=payload.insight_categories,
        )
        new_project = await projects.create_project(db, org_id=org.id, payload=project_input)
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    return _project_dto(new_project)


@router.get("/{slug}")
async def get_project(
    slug: str,
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    project = await _require_project(db, org, slug)
    return _project_dto(project)


@router.patch("/{slug}")
async def patch_project(
    slug: str,
    payload: ProjectPatch,
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    project = await _require_project(db, org, slug)
    try:
        updated = await projects.update_project(
            db,
            project=project,
            patch=payload.model_dump(exclude_unset=True),
        )
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    return _project_dto(updated)


@router.delete("/{slug}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_project(
    slug: str,
    user: Annotated[models.User, Depends(current_user)],
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    project = await _require_project(db, org, slug)
    # Only the org owner can delete projects (defense — change to roles in v2)
    if org.owner_user_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the org owner can delete projects")
    await projects.delete_project(db, project=project)


@router.post("/{slug}/preview")
async def preview_interview(
    slug: str,
    payload: PreviewRequest,
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    """
    Spin up an ephemeral conductor turn against the project's saved config.
    Nothing is persisted — this is just so users can sanity-check their
    intro message + research goals before sending invites.
    """
    project = await _require_project(db, org, slug)

    # If no conversation yet, return the configured opening message — saves a
    # round-trip and a token budget. Most users want to see "what does the bot
    # say first" as the basic sanity check.
    if not payload.messages:
        opening = project.intro_message.replace("{agent_name}", project.agent_display_name)
        return {
            "message": opening,
            "should_close": False,
            "detected_name": None,
            "detected_role": None,
            "question_number": 0,
            "preview": True,
        }

    # Otherwise run a real conductor turn.
    from agents.interview.conductor import InterviewConductor
    from api.saas.interview_router import _CONDUCTOR_TIER

    config = projects.to_interview_config(project)
    conductor = InterviewConductor(config, model_tier=_CONDUCTOR_TIER)

    # Convert to the wire format the conductor expects ('agent' / 'participant')
    wire_messages = [
        {
            "role": "agent" if m.role == "assistant" else "participant",
            "content": m.content,
        }
        for m in payload.messages
    ]
    # Question count = number of agent turns so far
    question_count = sum(1 for m in wire_messages if m["role"] == "agent")

    try:
        response = conductor.next_turn(
            messages=wire_messages,
            participant_role=payload.participant_role,
            participant_name=payload.participant_name,
            question_count=question_count,
            language=payload.language,
        )
    except Exception as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Conductor error: {e}")

    return {
        "message": response.message,
        "should_close": response.should_close,
        "detected_name": response.detected_name,
        "detected_role": response.detected_role,
        "question_number": response.question_number,
        "preview": True,
    }


# ── Owner-side sessions read ────────────────────────────────────────────────
# Lets the project owner see who's been through the interview + read the
# transcripts. Both endpoints scope through _require_project so cross-tenant
# access is impossible — only sessions belonging to the caller's org are visible.


def _session_summary(s: models.SaasSession) -> dict[str, Any]:
    return {
        "id": str(s.id),
        "status": s.status.value,
        "participant_name": s.participant_name,
        "participant_role": s.participant_role,
        "language": s.language,
        "message_count": s.message_count,
        "feedback_rating": s.feedback_rating,
        "created_at": s.created_at.isoformat(),
        "completed_at": s.completed_at.isoformat() if s.completed_at else None,
    }


@router.get("/{slug}/sessions")
async def list_project_sessions(
    slug: str,
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
    status_filter: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> dict[str, Any]:
    """Paginated list of sessions for one project.

    `status_filter` accepts the SessionStatus enum values: active, complete,
    expired, abandoned. Invalid values are silently dropped (returns all).
    """
    project = await _require_project(db, org, slug)

    parsed_status: models.SessionStatus | None = None
    if status_filter:
        try:
            parsed_status = models.SessionStatus(status_filter)
        except ValueError:
            parsed_status = None

    rows = await session_store.list_sessions_for_project(
        db,
        project_id=project.id,
        status=parsed_status,
        limit=max(1, min(200, limit)),
        offset=max(0, offset),
    )
    total = await session_store.count_sessions_for_project(
        db, project_id=project.id, status=parsed_status
    )
    return {
        "sessions": [_session_summary(r) for r in rows],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.get("/{slug}/sessions/{session_id}")
async def get_project_session(
    slug: str,
    session_id: uuid.UUID,
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    """Full transcript for one session, scoped to the owning project."""
    project = await _require_project(db, org, slug)
    session = await session_store.get_session_for_project(
        db, project_id=project.id, session_id=session_id
    )
    if session is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Session not found")

    msgs = await session_store.get_messages(db, session_id=session.id)
    return {
        "session": {
            **_session_summary(session),
            "transcript_summary": session.transcript_summary,
            "feedback_text": session.feedback_text,
            "expires_at": session.expires_at.isoformat(),
        },
        "messages": [
            {
                "role": m.role,
                "content": m.content,
                "theme_tags": m.theme_tags_json or [],
                "created_at": m.created_at.isoformat(),
            }
            for m in msgs
        ],
    }
