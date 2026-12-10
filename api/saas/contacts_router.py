"""
SaaS contacts endpoints — Phase 3a of the Nanodwarf research SaaS.

  GET    /api/saas/projects/{slug}/contacts            — list (paginated, filter by status)
  POST   /api/saas/projects/{slug}/contacts            — add a single contact
  POST   /api/saas/projects/{slug}/contacts/bulk       — bulk import from JSON rows or CSV text
  POST   /api/saas/projects/{slug}/contacts/upload     — bulk import from .csv or .xlsx file
  DELETE /api/saas/projects/{slug}/contacts/{id}       — soft delete

Tenancy: every endpoint resolves the project via `_require_project` which
filters by current_org. A user from org A cannot read/write contacts in
org B's projects, even with a guessed UUID — the project lookup returns 404
before the contact ID is ever consulted.

Audit: bulk imports log row counts but never email/name values. Soft deletes
log the actor (current_user.id) and the contact id.
"""

from __future__ import annotations

import logging
import os
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.ext.asyncio import AsyncSession

from agents.saas import contacts, invitations, models, projects
from agents.saas.auth import current_org, current_user
from agents.saas.db import get_session
from agents.shared.ratelimit import limiter


def _landing_base_url() -> str:
    """Where the participant's invite link points. Falls back to localhost so
    dev environments don't silently mint broken links."""
    return os.getenv("PUBLIC_WEB_URL", "http://localhost:3000").rstrip("/")

logger = logging.getLogger(__name__)

router = APIRouter(tags=["saas-contacts"])


# ── Schemas ─────────────────────────────────────────────────────────────────


class ContactCreate(BaseModel):
    email: EmailStr
    name: str | None = Field(default=None, max_length=120)
    phone: str | None = Field(default=None, max_length=40)
    role: str | None = Field(default=None, max_length=80)
    segment: str | None = Field(default=None, max_length=80)


class BulkRow(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    name: str | None = Field(default=None, max_length=120)
    phone: str | None = Field(default=None, max_length=40)
    role: str | None = Field(default=None, max_length=80)
    segment: str | None = Field(default=None, max_length=80)


class BulkImportBody(BaseModel):
    """
    One of `rows` or `csv_text` must be provided. `csv_text` is parsed
    server-side using the same code path as file uploads, so paste + upload
    behave identically.
    """
    rows: list[BulkRow] | None = None
    csv_text: str | None = None


# ── Helpers ─────────────────────────────────────────────────────────────────


def _contact_dto(c: models.Contact) -> dict[str, Any]:
    return {
        "id": str(c.id),
        "email": c.email,
        "name": c.name,
        "phone": c.phone,
        "role": c.role,
        "segment": c.segment,
        "status": c.status.value,
        "invited_at": c.invited_at.isoformat() if c.invited_at else None,
        "completed_at": c.completed_at.isoformat() if c.completed_at else None,
        "created_at": c.created_at.isoformat(),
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


@router.get("/{slug}/contacts")
async def list_project_contacts(
    slug: str,
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
    status_filter: str | None = None,
    limit: int = 200,
    offset: int = 0,
) -> dict[str, Any]:
    project = await _require_project(db, org, slug)

    parsed_status: models.ContactStatus | None = None
    if status_filter:
        try:
            parsed_status = models.ContactStatus(status_filter)
        except ValueError:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown status filter")

    rows, total = await contacts.list_contacts(
        db,
        project_id=project.id,
        status_filter=parsed_status,
        limit=max(1, min(limit, 500)),
        offset=max(0, offset),
    )
    return {
        "contacts": [_contact_dto(c) for c in rows],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.post("/{slug}/contacts", status_code=status.HTTP_201_CREATED)
async def create_contact(
    slug: str,
    payload: ContactCreate,
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    project = await _require_project(db, org, slug)
    try:
        contact = await contacts.add_contact(
            db,
            project_id=project.id,
            payload=contacts.ContactInput(
                email=str(payload.email),
                name=payload.name,
                phone=payload.phone,
                role=payload.role,
                segment=payload.segment,
            ),
        )
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    return _contact_dto(contact)


@router.post("/{slug}/contacts/bulk")
async def bulk_contacts(
    slug: str,
    payload: BulkImportBody,
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    project = await _require_project(db, org, slug)

    if payload.csv_text:
        rows = contacts.parse_csv_text(payload.csv_text)
    elif payload.rows:
        rows = [
            contacts.ContactInput(
                email=r.email, name=r.name, phone=r.phone, role=r.role, segment=r.segment
            )
            for r in payload.rows
        ]
    else:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Provide either `rows` or `csv_text`"
        )

    try:
        result = await contacts.bulk_import(db, project_id=project.id, rows=rows)
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    return result.as_dict()


@router.post("/{slug}/contacts/upload")
async def upload_contacts(
    slug: str,
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
    file: UploadFile = File(...),
) -> dict[str, Any]:
    project = await _require_project(db, org, slug)

    data = await file.read()
    name = (file.filename or "").lower()
    try:
        if name.endswith(".xlsx"):
            rows = contacts.parse_xlsx_bytes(data)
        elif name.endswith(".csv") or name.endswith(".txt"):
            rows = contacts.parse_csv_bytes(data)
        else:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                "Unsupported file type. Use .csv or .xlsx",
            )
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))

    try:
        result = await contacts.bulk_import(db, project_id=project.id, rows=rows)
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(e))
    return result.as_dict()


@router.delete("/{slug}/contacts/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_contact(
    slug: str,
    contact_id: uuid.UUID,
    user: Annotated[models.User, Depends(current_user)],
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    project = await _require_project(db, org, slug)
    contact = await contacts.get_contact(db, project_id=project.id, contact_id=contact_id)
    if not contact:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Contact not found")
    await contacts.soft_delete_contact(db, contact=contact)
    logger.info("contact.soft_delete project=%s contact=%s actor=%s", project.id, contact.id, user.id)
    return None


# ── Invitations (Phase 3b) ──────────────────────────────────────────────────


@router.post("/{slug}/contacts/{contact_id}/invite")
@limiter.limit("30/minute;200/hour")
async def invite_contact(
    request: Request,
    response: Response,
    slug: str,
    contact_id: uuid.UUID,
    user: Annotated[models.User, Depends(current_user)],
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    """Send (or re-send) an invitation email to a single contact."""
    project = await _require_project(db, org, slug)
    contact = await contacts.get_contact(db, project_id=project.id, contact_id=contact_id)
    if not contact:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Contact not found")
    if contact.status == models.ContactStatus.OPTED_OUT:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Contact has opted out of invitations.",
        )

    ok = await invitations.send_invitation(
        db,
        project=project,
        contact=contact,
        org_slug=org.slug,
        landing_base_url=_landing_base_url(),
        sender_name=user.name,
    )
    return {
        "sent": ok,
        "contact": _contact_dto(contact),
    }


@router.post("/{slug}/contacts/invite-all")
@limiter.limit("5/minute;20/hour")
async def invite_all_pending(
    request: Request,
    response: Response,
    slug: str,
    user: Annotated[models.User, Depends(current_user)],
    org: Annotated[models.Organization, Depends(current_org)],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, Any]:
    """Bulk-send invitations to every PENDING contact in this project.
    Limited to 500 contacts per call so a single bulk action can't fan out
    indefinitely — anyone needing more should iterate by status filter."""
    project = await _require_project(db, org, slug)
    pending, _total = await contacts.list_contacts(
        db,
        project_id=project.id,
        status_filter=models.ContactStatus.PENDING,
        limit=500,
    )

    base_url = _landing_base_url()
    sent = 0
    failed = 0
    for contact in pending:
        ok = await invitations.send_invitation(
            db,
            project=project,
            contact=contact,
            org_slug=org.slug,
            landing_base_url=base_url,
            sender_name=user.name,
        )
        if ok:
            sent += 1
        else:
            failed += 1

    logger.info(
        "invitation.bulk project=%s actor=%s sent=%d failed=%d",
        project.id, user.id, sent, failed,
    )
    return {"sent": sent, "failed": failed, "total_processed": sent + failed}
