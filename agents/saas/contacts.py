"""
SaaS contacts CRUD + bulk import helpers.

Three import paths, one bulk pipeline:
  1. Single add  → add_contact()
  2. Paste CSV   → parse_csv_text() → bulk_import()
  3. Upload file → parse_csv_bytes() / parse_xlsx_bytes() → bulk_import()

Tenancy invariant: every read/write is filtered by project_id, and the caller
must have already verified the project belongs to the current org. See the
router for the tenancy check.

Security notes:
- No PII (email/name) ever appears in log lines — we log row counts and indices.
- Soft delete sets deleted_at; lists default to filtering it out. Hard delete
  is intentionally not exposed yet (GDPR purge will come as a separate
  endpoint with stronger auth).
- Bulk size cap (MAX_BULK_ROWS) protects against accidental megabyte imports.
"""

from __future__ import annotations

import csv
import io
import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone

from email_validator import EmailNotValidError, validate_email
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from agents.saas import models

logger = logging.getLogger(__name__)

MAX_BULK_ROWS = 5000
MAX_UPLOAD_BYTES = 1_048_576  # 1 MiB


def _is_valid_email(email: str) -> bool:
    """Match Pydantic's EmailStr semantics so paste/upload and single-add reject
    the same set of addresses. check_deliverability=False skips the DNS round-trip
    (matches Pydantic's default and keeps bulk imports fast)."""
    try:
        validate_email(email, check_deliverability=False)
        return True
    except EmailNotValidError:
        return False


@dataclass
class ContactInput:
    email: str
    name: str | None = None
    phone: str | None = None
    role: str | None = None
    segment: str | None = None


@dataclass
class RowError:
    row: int
    reason: str  # safe message, no PII


@dataclass
class ImportResult:
    added: int = 0
    skipped_duplicates: int = 0
    errors: list[RowError] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {
            "added": self.added,
            "skipped_duplicates": self.skipped_duplicates,
            "errors": [{"row": e.row, "reason": e.reason} for e in self.errors],
        }


# ── Reads ────────────────────────────────────────────────────────────────────


async def list_contacts(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    status_filter: models.ContactStatus | None = None,
    include_deleted: bool = False,
    limit: int = 200,
    offset: int = 0,
) -> tuple[list[models.Contact], int]:
    """Return (rows, total). Soft-deleted rows excluded by default."""
    stmt = select(models.Contact).where(models.Contact.project_id == project_id)
    count_stmt = select(models.Contact).where(models.Contact.project_id == project_id)

    if not include_deleted:
        stmt = stmt.where(models.Contact.deleted_at.is_(None))
        count_stmt = count_stmt.where(models.Contact.deleted_at.is_(None))

    if status_filter is not None:
        stmt = stmt.where(models.Contact.status == status_filter)
        count_stmt = count_stmt.where(models.Contact.status == status_filter)

    stmt = stmt.order_by(models.Contact.created_at.desc()).limit(limit).offset(offset)

    rows = (await db.execute(stmt)).scalars().all()
    total = len((await db.execute(count_stmt)).scalars().all())
    return list(rows), total


async def get_contact(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    contact_id: uuid.UUID,
) -> models.Contact | None:
    res = await db.execute(
        select(models.Contact).where(
            models.Contact.project_id == project_id,
            models.Contact.id == contact_id,
            models.Contact.deleted_at.is_(None),
        )
    )
    return res.scalar_one_or_none()


# ── Writes ───────────────────────────────────────────────────────────────────


async def add_contact(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    payload: ContactInput,
) -> models.Contact:
    """Add a single contact. Raises ValueError on bad input or duplicate."""
    email = _normalize_email(payload.email)
    if not _is_valid_email(email):
        raise ValueError("Invalid email format")

    contact = models.Contact(
        project_id=project_id,
        email=email,
        name=_clean(payload.name, 120),
        phone=_clean(payload.phone, 40),
        role=_clean(payload.role, 80),
        segment=_clean(payload.segment, 80),
    )
    db.add(contact)
    try:
        await db.flush()
    except IntegrityError as e:
        raise ValueError("A contact with this email already exists in this project") from e
    return contact


async def soft_delete_contact(
    db: AsyncSession,
    *,
    contact: models.Contact,
) -> None:
    contact.deleted_at = datetime.now(timezone.utc)
    await db.flush()


async def bulk_import(
    db: AsyncSession,
    *,
    project_id: uuid.UUID,
    rows: list[ContactInput],
) -> ImportResult:
    """
    Insert rows in order. Returns per-row results without rolling back the batch
    on individual errors — partial success is the right behavior here so users
    don't lose 4999 valid contacts because row 17 had a typo.
    """
    if len(rows) > MAX_BULK_ROWS:
        raise ValueError(f"Too many rows: {len(rows)} (max {MAX_BULK_ROWS})")

    result = ImportResult()

    existing = await _existing_emails(db, project_id=project_id)
    seen_in_batch: set[str] = set()

    for idx, row in enumerate(rows, start=1):
        email = _normalize_email(row.email)

        if not _is_valid_email(email):
            result.errors.append(RowError(row=idx, reason="Invalid email format"))
            continue

        if email in existing or email in seen_in_batch:
            result.skipped_duplicates += 1
            continue

        contact = models.Contact(
            project_id=project_id,
            email=email,
            name=_clean(row.name, 120),
            phone=_clean(row.phone, 40),
            role=_clean(row.role, 80),
            segment=_clean(row.segment, 80),
        )
        db.add(contact)
        seen_in_batch.add(email)
        result.added += 1

    try:
        await db.flush()
    except IntegrityError:
        # Shouldn't happen given the dedupe above, but if it does we surface a
        # generic error rather than leaking the offending email.
        raise ValueError("Database rejected one of the contacts in this batch")

    logger.info(
        "contact.bulk_import project=%s added=%d skipped=%d errors=%d",
        project_id, result.added, result.skipped_duplicates, len(result.errors),
    )
    return result


# ── Parsers (paste-from-spreadsheet and file upload) ─────────────────────────


def parse_csv_text(text: str) -> list[ContactInput]:
    """
    Parse a CSV string into ContactInput rows. Header is auto-detected: if the
    first row's first cell looks like an email, treat it as data; otherwise
    treat as header and map columns by name (email, name, phone, role, segment).

    Tabs are accepted too — that's what you get when pasting from Excel/Sheets.
    """
    if len(text) > MAX_UPLOAD_BYTES:
        raise ValueError(f"Paste too large (max {MAX_UPLOAD_BYTES // 1024} KiB)")
    text = text.strip()
    if not text:
        return []

    sample = text[:1024]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",\t;")
    except csv.Error:
        dialect = csv.excel
        dialect.delimiter = "," if "," in sample else "\t"

    reader = csv.reader(io.StringIO(text), dialect)
    rows_raw = [r for r in reader if any(cell.strip() for cell in r)]
    if not rows_raw:
        return []

    first = rows_raw[0]
    if first and _is_valid_email((first[0] or "").strip()):
        # No header — assume positional: email, name, role, segment, phone
        header = ["email", "name", "role", "segment", "phone"]
        data_rows = rows_raw
    else:
        header = [(c or "").strip().lower() for c in first]
        data_rows = rows_raw[1:]

    return [_row_to_contact(header, r) for r in data_rows]


def parse_csv_bytes(data: bytes) -> list[ContactInput]:
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError(f"File too large (max {MAX_UPLOAD_BYTES // 1024} KiB)")
    return parse_csv_text(data.decode("utf-8-sig", errors="replace"))


def parse_xlsx_bytes(data: bytes) -> list[ContactInput]:
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError(f"File too large (max {MAX_UPLOAD_BYTES // 1024} KiB)")
    # Lazy import — openpyxl is heavy and not needed for CSV-only flows.
    from openpyxl import load_workbook

    wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    ws = wb.active
    if ws is None:
        return []

    rows_raw: list[list[str]] = []
    for row in ws.iter_rows(values_only=True):
        cells = [("" if c is None else str(c)).strip() for c in row]
        if any(cells):
            rows_raw.append(cells)
    if not rows_raw:
        return []

    first = rows_raw[0]
    if first and _is_valid_email((first[0] or "").strip()):
        header = ["email", "name", "role", "segment", "phone"]
        data_rows = rows_raw
    else:
        header = [(c or "").strip().lower() for c in first]
        data_rows = rows_raw[1:]

    return [_row_to_contact(header, r) for r in data_rows]


# ── Internals ────────────────────────────────────────────────────────────────


async def _existing_emails(db: AsyncSession, *, project_id: uuid.UUID) -> set[str]:
    res = await db.execute(
        select(models.Contact.email).where(
            models.Contact.project_id == project_id,
            models.Contact.deleted_at.is_(None),
        )
    )
    return {row[0].lower() for row in res.all()}


def _row_to_contact(header: list[str], row: list[str]) -> ContactInput:
    """Map a CSV row to ContactInput by header names. Unknown columns ignored."""
    by_name = {h: (row[i] if i < len(row) else "") for i, h in enumerate(header)}
    return ContactInput(
        email=by_name.get("email", "").strip(),
        name=by_name.get("name") or by_name.get("full_name") or None,
        phone=by_name.get("phone") or None,
        role=by_name.get("role") or by_name.get("title") or by_name.get("job_title") or None,
        segment=by_name.get("segment") or by_name.get("company") or by_name.get("group") or None,
    )


def _normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def _clean(value: str | None, max_len: int) -> str | None:
    if value is None:
        return None
    v = value.strip()
    if not v:
        return None
    return v[:max_len]
