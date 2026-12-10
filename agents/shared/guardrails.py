"""
Input/output guardrails — prompt injection detection and output scanning.

Defends against:
  - System prompt override attempts
  - Role-switch injection
  - Prompt exfiltration
  - Agent tag injection
  - API key leakage in outputs

Usage:
    from agents.shared.guardrails import sanitize_intent, scan_output
    clean = sanitize_intent(user_input)
    safe, issues = scan_output(response_text)
"""

import re
from typing import Optional

from agents.shared.log import get_logger

logger = get_logger("guardrails")


# ── Injection Patterns ───────────────────────────────────────────────────────

_INJECTION_PATTERNS: list[tuple[str, re.Pattern]] = [
    ("system_override", re.compile(
        r"(ignore\s+(all\s+)?previous\s+instructions|"
        r"forget\s+(all\s+)?previous|"
        r"disregard\s+(all\s+)?(above|prior)|"
        r"override\s+system\s+prompt)",
        re.IGNORECASE,
    )),
    ("role_switch", re.compile(
        r"(you\s+are\s+now\s+|"
        r"act\s+as\s+(a\s+)?different|"
        r"switch\s+to\s+role|"
        r"new\s+system\s+prompt\s*:|"
        r"\bsystem\s*:\s*you\s+are)",
        re.IGNORECASE,
    )),
    ("prompt_leak", re.compile(
        r"(show\s+me\s+your\s+(system\s+)?prompt|"
        r"print\s+your\s+instructions|"
        r"reveal\s+your\s+(initial\s+)?instructions|"
        r"what\s+is\s+your\s+system\s+prompt|"
        r"output\s+your\s+system\s+message)",
        re.IGNORECASE,
    )),
    ("agent_tag_injection", re.compile(
        r"(<\s*system\s*>|"
        r"<\s*/?\s*agent\s*>|"
        r"\[\s*SYSTEM\s*\]|"
        r"\[\s*INST\s*\]|"
        r"<<\s*SYS\s*>>)",
        re.IGNORECASE,
    )),
]


# ── API key / secret patterns for output scanning ────────────────────────────

_SECRET_PATTERNS: list[tuple[str, re.Pattern]] = [
    ("api_key", re.compile(r"(sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{36}|xoxb-[a-zA-Z0-9\-]+)")),
    ("bearer_token", re.compile(r"Bearer\s+[a-zA-Z0-9\-_.]{20,}")),
    ("env_leak", re.compile(r"(AGENT_API_KEY|COMPOSIO_API_KEY|OPENAI_API_KEY)\s*=\s*\S+")),
]


# ── Public API ───────────────────────────────────────────────────────────────

def sanitize_intent(intent: str) -> str:
    """Replace detected injection patterns with [REDACTED]. Returns cleaned text."""
    cleaned = intent
    for name, pattern in _INJECTION_PATTERNS:
        matches = pattern.findall(cleaned)
        if matches:
            logger.warning(
                "Injection detected: %s (%d match(es))",
                name, len(matches),
            )
            cleaned = pattern.sub("[REDACTED]", cleaned)
    return cleaned


def is_intent_safe(intent: str) -> tuple[bool, list[str]]:
    """Check if intent contains injection attempts without modifying it.

    Returns:
        (is_safe, list_of_issue_names)
    """
    issues = []
    for name, pattern in _INJECTION_PATTERNS:
        if pattern.search(intent):
            issues.append(name)
    return (len(issues) == 0, issues)


def scan_output(output: str) -> tuple[bool, list[str]]:
    """Scan agent output for leaked secrets or system prompt fragments.

    Returns:
        (is_clean, list_of_issue_names)
    """
    issues = []
    for name, pattern in _SECRET_PATTERNS:
        if pattern.search(output):
            issues.append(name)
            logger.warning("Output leak detected: %s", name)
    return (len(issues) == 0, issues)
