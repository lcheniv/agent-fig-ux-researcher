"""
Transactional email — Resend SDK with a clean dev fallback.

If RESEND_API_KEY is set we send for real. Otherwise we print the message
to stdout (logger.info) so local dev can copy/paste the link without
configuring a mail provider.
"""

from __future__ import annotations

import os
from dataclasses import dataclass

from agents.shared.log import get_logger

logger = get_logger("saas.email")


@dataclass
class EmailMessage:
    to: str
    subject: str
    text: str
    html: str | None = None
    from_address: str | None = None


def _default_from() -> str:
    return os.getenv("EMAIL_FROM", "Nanodwarf <no-reply@example.com>")


def send_email(message: EmailMessage) -> bool:
    """Send an email. Returns True on success (or on dev-mode log)."""
    api_key = os.getenv("RESEND_API_KEY")
    sender = message.from_address or _default_from()

    if not api_key:
        # Log the email body so the link is visible in console output.
        # In production this is a misconfiguration — log loudly so it surfaces
        # in Railway/Sentry rather than silently masquerading as a successful send.
        is_prod = os.getenv("RAILWAY_ENVIRONMENT") == "production"
        log = logger.error if is_prod else logger.info
        prefix = "EMAIL_NOT_CONFIGURED" if is_prod else "[dev-email]"
        log(
            "%s to=%s from=%s subject=%s\n  body=%s",
            prefix, message.to, sender, message.subject, message.text,
        )
        return not is_prod

    try:
        import resend

        resend.api_key = api_key
        payload = {
            "from": sender,
            "to": [message.to],
            "subject": message.subject,
            "text": message.text,
        }
        if message.html:
            payload["html"] = message.html
        resend.Emails.send(payload)
        logger.info("Sent email via Resend to %s subject=%s", message.to, message.subject)
        return True
    except Exception as e:
        logger.exception("Resend send failed: %s", e)
        return False


__all__ = ["EmailMessage", "send_email"]
