"""
SaaS invitation send + verify pipeline.

Lifecycle:
  PENDING contact → mint_invitation() → INVITED (email sent, invited_at set)
                  → participant clicks link → opened_at set
                  → participant accepts consent + starts → STARTED, started_session_id set
                  → session completes → COMPLETED (set by session complete endpoint)

The invitation token is the bearer credential for the participant. It is:
  - 32 random bytes, urlsafe-encoded
  - Stored hashed (sha256) in invitations.token_hash
  - Valid for 14 days by default
  - Not single-use — a participant may click the link multiple times before
    starting. We only mark opened_at on first hit; started_session_id once
    the session is created.
  - Revocable via Invitation.revoked_at (not exposed in UI yet)

Security: the token is in URL query params, so it's visible in browser history
and (in theory) referrer headers. That's acceptable for an interview invite —
same risk profile as Calendly, Stripe payment links, etc. — but worth a
re-evaluation if we ever attach payment or NDA-tier content to the same link.
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from agents.saas import models
from agents.saas.auth import hash_token, mint_opaque_token
from agents.saas.emailer import EmailMessage, send_email

logger = logging.getLogger(__name__)

INVITE_TOKEN_TTL = timedelta(days=14)


@dataclass
class InvitationResult:
    invitation_id: uuid.UUID
    raw_token: str
    contact_email: str


async def mint_invitation(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    contact: models.Contact,
    ttl: timedelta = INVITE_TOKEN_TTL,
) -> InvitationResult:
    """Create + persist an invitation row. Returns the RAW token for the email."""
    raw, hashed = mint_opaque_token()
    invitation = models.Invitation(
        project_id=project_id,
        contact_id=contact.id,
        token_hash=hashed,
        expires_at=datetime.now(timezone.utc) + ttl,
        sent_via=models.InviteChannel.EMAIL,
        sent_at=datetime.now(timezone.utc),
    )
    db.add(invitation)
    await db.flush()
    return InvitationResult(
        invitation_id=invitation.id,
        raw_token=raw,
        contact_email=contact.email,
    )


async def find_invitation_by_token(
    db: AsyncSession,
    *,
    raw_token: str,
    project_id: uuid.UUID | None = None,
) -> models.Invitation | None:
    """Look up an invitation by raw token. Returns None if missing/expired/revoked.
    Pass project_id to extra-check the invitation belongs to that project (the
    landing endpoint does this so a token can't be used cross-project)."""
    hashed = hash_token(raw_token)
    stmt = select(models.Invitation).where(models.Invitation.token_hash == hashed)
    if project_id is not None:
        stmt = stmt.where(models.Invitation.project_id == project_id)

    result = await db.execute(stmt)
    invitation = result.scalar_one_or_none()
    if not invitation:
        return None
    if invitation.revoked_at is not None:
        return None
    if invitation.expires_at < datetime.now(timezone.utc):
        return None
    return invitation


async def mark_opened(db: AsyncSession, *, invitation: models.Invitation) -> None:
    """Set opened_at on first landing-page visit. No-op on subsequent visits
    so we capture the first-touch timestamp, not the latest."""
    if invitation.opened_at is None:
        invitation.opened_at = datetime.now(timezone.utc)
        await db.flush()


async def mark_started(
    db: AsyncSession,
    *,
    invitation: models.Invitation,
    session_id: uuid.UUID,
) -> None:
    """Link the invitation to the session that was just created from it.
    Idempotent — if the participant somehow triggers two sessions from one
    invite, we keep the first session_id (this should not happen normally)."""
    if invitation.started_session_id is None:
        invitation.started_session_id = session_id
        await db.flush()


def build_invitation_email(
    *,
    contact: models.Contact,
    project: models.Project,
    landing_url: str,
    sender_name: str | None = None,
) -> EmailMessage:
    """Compose the invitation email. Plain-text only for now; HTML can come
    in a polish pass. Personalization uses contact.name when available, falls
    back to a generic greeting.

    Copy rules (matches feedback memory): no em-dashes in user-facing copy.
    """
    greeting = f"Hi {contact.name.split()[0]}," if contact.name else "Hi there,"
    who = sender_name or "The team"
    subject = f"{who} would love 12 minutes of your time"

    text = (
        f"{greeting}\n\n"
        f"{who} is running a short research project on \"{project.name}\" and "
        f"would value your perspective.\n\n"
        "The interview is conversational. You chat with an AI assistant that "
        "asks thoughtful follow-ups, all on your own schedule. It takes about "
        f"{project.session_duration_minutes} minutes.\n\n"
        f"Start when you're ready:\n{landing_url}\n\n"
        "You can stop at any time. Your responses go to the research team. "
        "If you'd rather not participate, you can ignore this email.\n\n"
        f"This invitation was sent via Nanodwarf and expires in 14 days."
    )
    return EmailMessage(to=contact.email, subject=subject, text=text)


async def send_invitation(
    db: AsyncSession,
    *,
    project: models.Project,
    contact: models.Contact,
    org_slug: str,
    landing_base_url: str,
    sender_name: str | None = None,
) -> bool:
    """
    End-to-end: mint a token, persist the Invitation row, send the email,
    and update the contact's status. Returns True on email-send success.

    The contact row is updated even if the email send fails (we logged the
    attempt and bumped status to INVITED); the caller can retry by calling
    again. A future polish would be to make this idempotent with a "last
    invite sent in the past 5 min, skip" check.

    org_slug is passed explicitly rather than read off project.org because
    routers may not have eager-loaded the relationship.
    """
    result = await mint_invitation(db, project_id=project.id, contact=contact)
    landing_url = (
        f"{landing_base_url.rstrip('/')}"
        f"/r/{org_slug}/{project.slug}?invite={result.raw_token}"
    )
    message = build_invitation_email(
        contact=contact,
        project=project,
        landing_url=landing_url,
        sender_name=sender_name,
    )
    ok = send_email(message)

    # Bump contact lifecycle regardless of send success — we want the UI to
    # show an attempt was made and let the user retry if needed.
    contact.status = models.ContactStatus.INVITED
    contact.invited_at = datetime.now(timezone.utc)
    await db.flush()

    logger.info(
        "invitation.send project=%s contact=%s sent=%s",
        project.id, contact.id, ok,
    )
    return ok
