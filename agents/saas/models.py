"""
SaaS ORM models.

Information architecture:
  users ── (owns) ── organizations ── (n) ── projects ── (n) ── contacts
                                                    └─ (n) ── saas_sessions ── (n) ── saas_messages
                                                    └─ (n) ── saas_insights
                                                    └─ (n) ── saas_synthesis_reports
                                                    └─ (n) ── invitations
  organizations ── (1) ── subscriptions (Stripe)
  organizations ── (n) ── api_keys, usage_events

Multi-tenancy invariant: every project-scoped row carries project_id, every
project carries org_id. Two-level filter on every query enforces isolation.
"""

from __future__ import annotations

import enum
import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from agents.saas.db import Base


def _uuid_pk() -> Mapped[uuid.UUID]:
    return mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _created_at() -> Mapped[datetime]:
    return mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


def _pg_enum(enum_cls, name: str) -> Enum:
    """Postgres-backed Enum that persists enum VALUES (lowercase strings)
    rather than member NAMES (uppercase). The Alembic migration created the
    enum types with the lowercase values, so we must match — otherwise
    inserts hit `invalid input value for enum X: "FOO"` from asyncpg.
    """
    return Enum(enum_cls, name=name, values_callable=lambda e: [m.value for m in e])


# ── Enums ────────────────────────────────────────────────────────────────────


class OrgRole(enum.StrEnum):
    OWNER = "owner"
    ADMIN = "admin"
    MEMBER = "member"


class PlanTier(enum.StrEnum):
    FREE = "free"
    STARTER = "starter"
    PRO = "pro"
    ENTERPRISE = "enterprise"


class ProjectStatus(enum.StrEnum):
    DRAFT = "draft"
    ACTIVE = "active"
    ARCHIVED = "archived"


class ContactStatus(enum.StrEnum):
    PENDING = "pending"
    INVITED = "invited"
    STARTED = "started"
    COMPLETED = "completed"
    OPTED_OUT = "opted_out"


class InviteChannel(enum.StrEnum):
    EMAIL = "email"
    SMS = "sms"
    LINK = "link"


class SessionStatus(enum.StrEnum):
    ACTIVE = "active"
    COMPLETE = "complete"
    EXPIRED = "expired"
    ABANDONED = "abandoned"


class SubscriptionStatus(enum.StrEnum):
    TRIALING = "trialing"
    ACTIVE = "active"
    PAST_DUE = "past_due"
    CANCELED = "canceled"
    INCOMPLETE = "incomplete"


class InsightPriority(enum.StrEnum):
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"


# ── Users + Orgs ─────────────────────────────────────────────────────────────


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = _uuid_pk()
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    google_sub: Mapped[str | None] = mapped_column(String(255), nullable=True, index=True)
    stripe_customer_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()

    memberships: Mapped[list[OrgMember]] = relationship(back_populates="user", cascade="all, delete-orphan")
    owned_orgs: Mapped[list[Organization]] = relationship(back_populates="owner")


class Organization(Base):
    __tablename__ = "organizations"

    id: Mapped[uuid.UUID] = _uuid_pk()
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    owner_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    plan_tier: Mapped[PlanTier] = mapped_column(_pg_enum(PlanTier, "plan_tier"), nullable=False, default=PlanTier.FREE)
    branding_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = _created_at()

    owner: Mapped[User] = relationship(back_populates="owned_orgs")
    members: Mapped[list[OrgMember]] = relationship(back_populates="org", cascade="all, delete-orphan")
    projects: Mapped[list[Project]] = relationship(back_populates="org", cascade="all, delete-orphan")
    subscription: Mapped[Subscription | None] = relationship(back_populates="org", uselist=False, cascade="all, delete-orphan")


class OrgMember(Base):
    __tablename__ = "org_members"
    __table_args__ = (UniqueConstraint("user_id", "org_id", name="uq_org_member"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    org_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    role: Mapped[OrgRole] = mapped_column(_pg_enum(OrgRole, "org_role"), nullable=False, default=OrgRole.MEMBER)
    created_at: Mapped[datetime] = _created_at()

    user: Mapped[User] = relationship(back_populates="memberships")
    org: Mapped[Organization] = relationship(back_populates="members")


# ── Projects ─────────────────────────────────────────────────────────────────


class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (UniqueConstraint("org_id", "slug", name="uq_project_slug_per_org"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    org_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), nullable=False)
    status: Mapped[ProjectStatus] = mapped_column(_pg_enum(ProjectStatus, "project_status"), nullable=False, default=ProjectStatus.DRAFT)

    # Research configuration — mapped to InterviewConfig at runtime by projects.py
    agent_display_name: Mapped[str] = mapped_column(String(120), nullable=False, default="Research Assistant")
    agent_purpose: Mapped[str] = mapped_column(Text, nullable=False, default="learning how you work and where better tools could help")
    intro_message: Mapped[str] = mapped_column(Text, nullable=False)
    audience_context: Mapped[str] = mapped_column(Text, nullable=False, default="")
    research_goals: Mapped[str] = mapped_column(Text, nullable=False, default="")
    language_default: Mapped[str] = mapped_column(String(8), nullable=False, default="en")
    participant_roles_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    question_bank_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    insight_categories_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    session_duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=12)
    questions_per_session: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    synthesis_framework: Mapped[str] = mapped_column(String(16), nullable=False, default="RICE")

    # Branding
    brand_logo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    brand_accent_hex: Mapped[str | None] = mapped_column(String(7), nullable=True)
    public_insights_token: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)

    created_at: Mapped[datetime] = _created_at()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=_now)

    org: Mapped[Organization] = relationship(back_populates="projects")
    contacts: Mapped[list[Contact]] = relationship(back_populates="project", cascade="all, delete-orphan")
    sessions: Mapped[list[SaasSession]] = relationship(back_populates="project", cascade="all, delete-orphan")


# ── Contacts + Invitations ───────────────────────────────────────────────────


class Contact(Base):
    __tablename__ = "contacts"
    __table_args__ = (UniqueConstraint("project_id", "email", name="uq_contact_email_per_project"),)

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    role: Mapped[str | None] = mapped_column(String(80), nullable=True)
    segment: Mapped[str | None] = mapped_column(String(80), nullable=True)
    custom_fields_json: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    status: Mapped[ContactStatus] = mapped_column(_pg_enum(ContactStatus, "contact_status"), nullable=False, default=ContactStatus.PENDING)
    invited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    created_at: Mapped[datetime] = _created_at()

    project: Mapped[Project] = relationship(back_populates="contacts")


class Invitation(Base):
    __tablename__ = "invitations"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("contacts.id", ondelete="CASCADE"), nullable=True, index=True)
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    sent_via: Mapped[InviteChannel] = mapped_column(_pg_enum(InviteChannel, "invite_channel"), nullable=False, default=InviteChannel.EMAIL)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    started_session_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("saas_sessions.id", ondelete="SET NULL"), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()


# ── Sessions + Messages ──────────────────────────────────────────────────────


class SaasSession(Base):
    __tablename__ = "saas_sessions"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("contacts.id", ondelete="SET NULL"), nullable=True, index=True)
    participant_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    participant_role: Mapped[str | None] = mapped_column(String(120), nullable=True)
    status: Mapped[SessionStatus] = mapped_column(_pg_enum(SessionStatus, "session_status"), nullable=False, default=SessionStatus.ACTIVE)
    language: Mapped[str] = mapped_column(String(8), nullable=False, default="en")
    message_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    transcript_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    feedback_rating: Mapped[int | None] = mapped_column(Integer, nullable=True)
    feedback_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    consent_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()

    project: Mapped[Project] = relationship(back_populates="sessions")
    messages: Mapped[list[SaasMessage]] = relationship(back_populates="session", cascade="all, delete-orphan", order_by="SaasMessage.id")


class SaasMessage(Base):
    __tablename__ = "saas_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("saas_sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    role: Mapped[str] = mapped_column(String(16), nullable=False)  # 'assistant' | 'user'
    content: Mapped[str] = mapped_column(Text, nullable=False)
    theme_tags_json: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = _created_at()

    session: Mapped[SaasSession] = relationship(back_populates="messages")


# ── Insights + Synthesis ─────────────────────────────────────────────────────


class SaasInsight(Base):
    __tablename__ = "saas_insights"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    role: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False)
    quote: Mapped[str | None] = mapped_column(Text, nullable=True)
    priority: Mapped[InsightPriority] = mapped_column(_pg_enum(InsightPriority, "insight_priority"), nullable=False, default=InsightPriority.MEDIUM)
    source_session_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    generated_at: Mapped[datetime] = _created_at()


class SaasSynthesisReport(Base):
    __tablename__ = "saas_synthesis_reports"

    id: Mapped[uuid.UUID] = _uuid_pk()
    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    report_markdown: Mapped[str] = mapped_column(Text, nullable=False)
    session_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    theme_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    generated_at: Mapped[datetime] = _created_at()


# ── Billing ──────────────────────────────────────────────────────────────────


class Subscription(Base):
    __tablename__ = "subscriptions"

    id: Mapped[uuid.UUID] = _uuid_pk()
    org_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), unique=True, nullable=False)
    stripe_subscription_id: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    plan_tier: Mapped[PlanTier] = mapped_column(_pg_enum(PlanTier, "plan_tier"), nullable=False, default=PlanTier.FREE)
    status: Mapped[SubscriptionStatus] = mapped_column(_pg_enum(SubscriptionStatus, "subscription_status"), nullable=False, default=SubscriptionStatus.ACTIVE)
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = _created_at()

    org: Mapped[Organization] = relationship(back_populates="subscription")


class UsageEvent(Base):
    __tablename__ = "usage_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    org_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    occurred_at: Mapped[datetime] = _created_at()


class ApiKey(Base):
    __tablename__ = "api_keys"

    id: Mapped[uuid.UUID] = _uuid_pk()
    org_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    hashed_key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    scopes_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    created_at: Mapped[datetime] = _created_at()


# ── Auth tokens (magic link, email verification, password reset) ─────────────


class AuthToken(Base):
    """Single-use tokens for magic links, email verification, password resets."""

    __tablename__ = "auth_tokens"

    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    purpose: Mapped[str] = mapped_column(String(32), nullable=False)  # 'magic_link' | 'verify_email' | 'password_reset'
    token_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = _created_at()


__all__ = [
    "ApiKey",
    "AuthToken",
    "Contact",
    "ContactStatus",
    "InsightPriority",
    "InviteChannel",
    "Invitation",
    "OrgMember",
    "OrgRole",
    "Organization",
    "PlanTier",
    "Project",
    "ProjectStatus",
    "SaasInsight",
    "SaasMessage",
    "SaasSession",
    "SaasSynthesisReport",
    "SessionStatus",
    "Subscription",
    "SubscriptionStatus",
    "UsageEvent",
    "User",
]
