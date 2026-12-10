"""
Shared FastAPI auth dependency.

Usage in any router:
    from agents.shared.auth import require_api_key
    from fastapi import Depends

    @router.post("/my-endpoint")
    async def handler(_key: str = Depends(require_api_key)):
        ...
"""
from __future__ import annotations

import os
import secrets

from fastapi import Header, HTTPException, status


def require_api_key(x_agent_key: str = Header(..., alias="x-agent-key")) -> str:
    """
    Verify the X-Agent-Key header against AGENT_API_KEY env var.

    Raises 500 if the key is not configured server-side, 401 if the
    provided key doesn't match. Uses secrets.compare_digest to prevent
    timing attacks.
    """
    expected = os.getenv("AGENT_API_KEY", "")
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Server misconfigured: AGENT_API_KEY not set",
        )
    if not secrets.compare_digest(x_agent_key.encode(), expected.encode()):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid API key.",
        )
    return x_agent_key
