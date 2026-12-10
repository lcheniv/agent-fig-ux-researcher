"""
Centralized configuration — loads .env once at import time.

Every module that needs env vars should import from here instead of
calling load_dotenv() + os.getenv() independently.

Usage:
    from agents.shared.config import env, env_required, COMPOSIO_API_KEY
"""

import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).parent.parent.parent
ENV_PATH = ROOT / ".env"
load_dotenv(ENV_PATH, override=True)


def env(key: str, default: str = "") -> str:
    """Get an env var with a default."""
    return os.getenv(key, default)


def env_required(key: str) -> str:
    """Get an env var or raise if missing."""
    val = os.getenv(key)
    if not val:
        raise RuntimeError(f"{key} not set in .env")
    return val


# Commonly used keys (typed, IDE-discoverable)
AGENT_API_KEY = env("AGENT_API_KEY")
COMPOSIO_API_KEY = env("COMPOSIO_API_KEY")
USER_EMAIL = env("USER_EMAIL")
USER_ID = env("USER_ID", "default")
