"""
Project management — CRUD helpers + InterviewConfig adapter.

The critical function here is `to_interview_config()`: it maps a `Project`
ORM row to an `InterviewConfig` dataclass so the existing stateless
conductor at `agents/interview/conductor.py:234` runs unchanged. That's
the whole reason the SaaS layer can reuse the engines instead of forking
them.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from agents.interview.config import InterviewConfig
from agents.saas import models


# ── Defaults ─────────────────────────────────────────────────────────────────


DEFAULT_INTRO_MESSAGE = (
    "Hi! I'm {agent_name}, here to learn about your work and where better "
    "tools could genuinely make your day easier.\n\n"
    "No survey, no right or wrong answers — just a real conversation. Takes "
    "about 10 to 12 minutes, and what you share goes directly to the team "
    "deciding what gets built and improved next.\n\n"
    "To start: what's your name and what's your role?"
)

DEFAULT_CLOSING_MESSAGE = (
    "That's really helpful — thank you for taking the time. Your feedback "
    "goes straight to the team."
)


# ── Slug generation ─────────────────────────────────────────────────────────


_SLUG_RE = re.compile(r"[^a-z0-9]+")


def slugify(text: str) -> str:
    base = _SLUG_RE.sub("-", text.lower()).strip("-")
    return base[:60] or "project"


async def _unique_slug(db: AsyncSession, org_id: uuid.UUID, seed: str) -> str:
    base = slugify(seed)
    candidate = base
    for n in range(1, 1000):
        existing = await db.execute(
            select(models.Project.id).where(
                models.Project.org_id == org_id,
                models.Project.slug == candidate,
            )
        )
        if not existing.scalar_one_or_none():
            return candidate
        candidate = f"{base}-{n}"
    raise RuntimeError("Could not allocate a unique project slug")


# ── Input shape ─────────────────────────────────────────────────────────────


@dataclass
class ProjectInput:
    """Validated payload from the wizard or CRUD API."""

    name: str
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

    def validate(self) -> None:
        if not self.name or not self.name.strip():
            raise ValueError("Project name is required")
        if self.session_duration_minutes <= 0:
            raise ValueError("Session duration must be positive")
        if self.questions_per_session <= 0:
            raise ValueError("Questions per session must be positive")
        if self.synthesis_framework not in {"RICE", "MOSCOW", "KANO", "ICE"}:
            raise ValueError("Unknown synthesis framework")


# ── CRUD ────────────────────────────────────────────────────────────────────


async def create_project(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    payload: ProjectInput,
) -> models.Project:
    payload.validate()
    slug = await _unique_slug(db, org_id, payload.name)

    project = models.Project(
        org_id=org_id,
        name=payload.name.strip(),
        slug=slug,
        status=models.ProjectStatus.DRAFT,
        agent_display_name=payload.agent_display_name or "Research Assistant",
        agent_purpose=payload.agent_purpose or "",
        intro_message=(payload.intro_message or DEFAULT_INTRO_MESSAGE).strip(),
        audience_context=payload.audience_context or "",
        research_goals=payload.research_goals or "",
        language_default=payload.language_default or "en",
        participant_roles_json=list(payload.participant_roles or []),
        question_bank_json={},
        insight_categories_json=list(payload.insight_categories or []),
        session_duration_minutes=payload.session_duration_minutes,
        questions_per_session=payload.questions_per_session,
        synthesis_framework=payload.synthesis_framework,
        brand_logo_url=payload.brand_logo_url,
        brand_accent_hex=payload.brand_accent_hex,
    )
    db.add(project)
    try:
        await db.flush()
    except IntegrityError as e:
        raise ValueError("A project with this slug already exists for the org") from e
    return project


async def get_project_by_slug(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    slug: str,
) -> models.Project | None:
    result = await db.execute(
        select(models.Project).where(
            models.Project.org_id == org_id,
            models.Project.slug == slug,
        )
    )
    return result.scalar_one_or_none()


async def get_project_by_id(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
    project_id: uuid.UUID,
) -> models.Project | None:
    result = await db.execute(
        select(models.Project).where(
            models.Project.org_id == org_id,
            models.Project.id == project_id,
        )
    )
    return result.scalar_one_or_none()


async def list_projects_for_org(
    db: AsyncSession,
    *,
    org_id: uuid.UUID,
) -> list[models.Project]:
    result = await db.execute(
        select(models.Project)
        .where(models.Project.org_id == org_id)
        .order_by(models.Project.created_at.desc())
    )
    return list(result.scalars().all())


_UPDATABLE_FIELDS = {
    "name", "intro_message", "audience_context", "research_goals",
    "agent_display_name", "agent_purpose", "language_default",
    "session_duration_minutes", "questions_per_session", "synthesis_framework",
    "brand_logo_url", "brand_accent_hex", "status",
}


async def update_project(
    db: AsyncSession,
    *,
    project: models.Project,
    patch: dict[str, Any],
) -> models.Project:
    for k, v in patch.items():
        if k in _UPDATABLE_FIELDS and v is not None:
            setattr(project, k, v)
    # JSON-list fields need explicit mutation flagging on SQLAlchemy
    if "participant_roles" in patch and patch["participant_roles"] is not None:
        project.participant_roles_json = list(patch["participant_roles"])
    if "insight_categories" in patch and patch["insight_categories"] is not None:
        project.insight_categories_json = list(patch["insight_categories"])
    await db.flush()
    return project


async def delete_project(db: AsyncSession, *, project: models.Project) -> None:
    await db.delete(project)


# ── The InterviewConfig adapter ─────────────────────────────────────────────


def build_context_for_llm(project: models.Project) -> str:
    """Compose the conductor's system-prompt context from project config fields."""
    parts: list[str] = []
    parts.append(f"PROJECT: {project.name}")
    if project.agent_purpose:
        parts.append(f"\nPURPOSE: {project.agent_purpose}")
    if project.audience_context:
        parts.append(f"\nAUDIENCE:\n{project.audience_context.strip()}")
    if project.research_goals:
        parts.append(f"\nRESEARCH GOALS — what we're trying to learn:\n{project.research_goals.strip()}")
    if project.participant_roles_json:
        parts.append(
            "\nPARTICIPANT ROLES (use these to tailor questions):\n"
            + "\n".join(f"  • {role}" for role in project.participant_roles_json)
        )
    if project.insight_categories_json:
        parts.append(
            "\nINSIGHT CATEGORIES — themes to listen for and tag:\n"
            + "\n".join(f"  • {c}" for c in project.insight_categories_json)
        )
    parts.append(
        "\n\nCONDUCT YOURSELF AS: a warm, curious senior UX researcher. "
        "Ask one focused question at a time. Listen for surprise, friction, "
        "and emotion — those are signal. Follow up when something is vague. "
        "Never lecture, never pitch. Honor the participant's time."
    )
    return "\n".join(parts)


def to_interview_config(project: models.Project) -> InterviewConfig:
    """
    Adapter — convert a Project ORM row into the InterviewConfig dataclass
    the existing conductor expects.

    Keep this function the only place that knows how to bridge the two.
    """
    return InterviewConfig(
        name=f"project-{project.slug}",
        agent_display_name=project.agent_display_name,
        agent_purpose=project.agent_purpose,
        participant_types=list(project.participant_roles_json or []),
        context_for_llm=build_context_for_llm(project),
        session_duration_minutes=project.session_duration_minutes,
        follow_up_depth=2,
        questions_per_session=project.questions_per_session,
        synthesis_framework=project.synthesis_framework,
        report_format="saas",
        session_expiry_hours=168,
        opening_message_template=project.intro_message,
        closing_message=DEFAULT_CLOSING_MESSAGE,
    )


__all__ = [
    "DEFAULT_CLOSING_MESSAGE",
    "DEFAULT_INTRO_MESSAGE",
    "ProjectInput",
    "build_context_for_llm",
    "create_project",
    "delete_project",
    "get_project_by_id",
    "get_project_by_slug",
    "list_projects_for_org",
    "slugify",
    "to_interview_config",
    "update_project",
]
