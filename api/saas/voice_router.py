"""
Voice runtime — OpenAI-compatible LLM endpoint that ElevenLabs Conversational
AI agents point at. Wraps the same InterviewConductor that powers the text
chat, so spoken interviews stay on-script with the project's research goals,
question bank, and adaptive logic.

  ElevenLabs Agent (STT + VAD + TTS)
        |  chat completions (custom LLM)
        v
  POST /api/saas/voice/llm
        - reads x-session-id header
        - loads session + project from DB
        - runs InterviewConductor.next_turn() with the DB-stored history
        - streams the response in OpenAI delta-chunk format
        - persists user + assistant turns so text resume still works
"""

from __future__ import annotations

import asyncio
import json
import os
import time
import uuid
from collections.abc import AsyncGenerator
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from agents.interview.conductor import InterviewConductor
from agents.saas import models, projects, sessions
from agents.saas.db import get_session
from agents.shared.llm import ModelTier
from agents.shared.log import get_logger

router = APIRouter(tags=["saas-voice"])
logger = get_logger("saas.voice_router")

# Voice mode uses FAST tier (Gemini Flash) by default, not DEEP.
# Reason: ElevenLabs Conversational AI caps the LLM round-trip at
# 15 seconds (cascade_timeout_seconds). Gemini Pro (DEEP) routinely
# takes 4-7 seconds and occasionally hits 10s+, which causes ElevenLabs
# to terminate the conversation with "custom_llm generation failed".
# Gemini Flash returns in 1-2 seconds reliably, well inside the budget.
#
# Override with SAAS_VOICE_TIER if you want to experiment, but recognise
# that the cascade_timeout is the hard constraint.
_VOICE_TIER = ModelTier(os.getenv("SAAS_VOICE_TIER", "fast").lower())


# ── OpenAI-compatible request schema ─────────────────────────────────────────


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant", "tool"]
    content: str | None = None


class ChatCompletionRequest(BaseModel):
    messages: list[ChatMessage]
    model: str | None = None
    stream: bool = False
    temperature: float | None = None
    max_tokens: int | None = None
    # ElevenLabs may pass arbitrary extra body fields; ignore them.
    model_config = {"extra": "ignore"}


# ── Helpers ──────────────────────────────────────────────────────────────────


def _latest_user_utterance(messages: list[ChatMessage]) -> str | None:
    """Walk the message list backwards and return the most recent user text."""
    for msg in reversed(messages):
        if msg.role == "user" and msg.content:
            return msg.content.strip()
    return None


def _sse(payload: dict) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _openai_chunk(chat_id: str, delta: dict, finish_reason: str | None = None) -> dict:
    return {
        "id": chat_id,
        "object": "chat.completion.chunk",
        "created": int(time.time()),
        "model": "nanodwarf-conductor",
        "choices": [{"index": 0, "delta": delta, "finish_reason": finish_reason}],
    }


def _openai_full(chat_id: str, content: str) -> dict:
    return {
        "id": chat_id,
        "object": "chat.completion",
        "created": int(time.time()),
        "model": "nanodwarf-conductor",
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": content},
                "finish_reason": "stop",
            }
        ],
        "usage": {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0},
    }


# ── Endpoint ─────────────────────────────────────────────────────────────────


@router.post("/llm")
async def chat_completions(
    payload: ChatCompletionRequest,
    db: Annotated[AsyncSession, Depends(get_session)],
    x_session_id: Annotated[str | None, Header(alias="x-session-id")] = None,
):
    """Drop-in OpenAI chat-completions endpoint for ElevenLabs Conversational AI.

    Authenticates by knowledge of session_id (UUID4, ~122 bits of entropy) —
    same trust model as the public participant chat endpoints.
    """

    if not x_session_id:
        raise HTTPException(status_code=400, detail="Missing x-session-id header")

    try:
        session_id = uuid.UUID(x_session_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid x-session-id (not a UUID)")

    pair = await sessions.get_session_with_project(db, session_id=session_id)
    if pair is None:
        raise HTTPException(status_code=404, detail="Session not found")
    session, project = pair
    if session.status != models.SessionStatus.ACTIVE:
        raise HTTPException(status_code=410, detail="Session not active")

    utterance = _latest_user_utterance(payload.messages)
    if not utterance:
        # ElevenLabs occasionally probes the endpoint with an empty user turn;
        # respond politely so the agent doesn't dead-end.
        return _openai_full(f"chatcmpl-{uuid.uuid4().hex[:24]}",
                            "I'm here. Whenever you're ready, just start talking.")

    # Persist the participant's spoken turn first; the conductor reads it back
    # via the messages query so the system prompt + history match.
    await sessions.append_message(db, session=session, role="user", content=utterance)
    msg_rows = await sessions.get_messages(db, session_id=session_id)
    question_count = sum(1 for m in msg_rows if m.role == "user")

    # Snapshot the project config + identity off the attached session before
    # commit so we don't access detached objects in the worker thread.
    config = projects.to_interview_config(project)
    conductor = InterviewConductor(config=config, model_tier=_VOICE_TIER)
    conductor_messages = sessions.to_conductor_messages(msg_rows)
    participant_name = session.participant_name
    participant_role = session.participant_role
    language = session.language

    loop = asyncio.get_event_loop()

    def _run_conductor():
        return conductor.next_turn(
            messages=conductor_messages,
            participant_role=participant_role,
            question_count=question_count,
            participant_name=participant_name,
            language=language,
        )

    try:
        response = await loop.run_in_executor(None, _run_conductor)
    except Exception as e:
        logger.error("Voice conductor failed for session %s: %s", session_id, e)
        # Roll back the orphan user turn so a retry doesn't double-count.
        await db.delete(msg_rows[-1])
        await db.flush()
        raise HTTPException(status_code=503,
                            detail="The researcher had trouble responding. Try again.") from e

    # Capture identity updates surfaced by the conductor (name/role detection)
    if response.detected_name or response.detected_role:
        await sessions.update_participant_identity(
            db,
            session=session,
            name=response.detected_name,
            role=response.detected_role,
        )

    # Persist the assistant's spoken response so /r/c/:id text resume still works.
    await sessions.append_message(
        db, session=session, role="assistant", content=response.message
    )

    chat_id = f"chatcmpl-{uuid.uuid4().hex[:24]}"
    reply = response.message

    if not payload.stream:
        return _openai_full(chat_id, reply)

    async def event_stream() -> AsyncGenerator[str, None]:
        # First chunk announces the role — required by some OpenAI clients.
        yield _sse(_openai_chunk(chat_id, {"role": "assistant"}))

        # Stream in small word groups for the "live typing" feel + lower latency
        # to ElevenLabs' TTS pipeline. ElevenLabs starts speaking as soon as the
        # first sentence-ish chunk arrives, so the perceived response time is
        # the time to first chunk, not the total.
        words = reply.split(" ")
        chunk_size = 3
        for i in range(0, len(words), chunk_size):
            piece = " ".join(words[i : i + chunk_size])
            if i + chunk_size < len(words):
                piece += " "
            yield _sse(_openai_chunk(chat_id, {"content": piece}))
            await asyncio.sleep(0.015)

        yield _sse(_openai_chunk(chat_id, {}, finish_reason="stop"))
        yield "data: [DONE]\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
