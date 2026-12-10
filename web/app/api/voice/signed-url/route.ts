/**
 * GET /api/voice/signed-url
 *
 * Mints a temporary signed WebSocket URL the browser uses to connect to the
 * Nanodwarf ElevenLabs Conversational AI agent. Keeps ELEVENLABS_API_KEY
 * server-side; the URL is short-lived and bound to a single conversation
 * (~15 min window from issue per ElevenLabs).
 *
 * Auth: the participant is "authenticated" by knowing the session_id, same
 * trust model as POST /api/saas/r/sessions/:id/message. We sanity-check the
 * shape (UUID) and that the session exists by hitting our resume endpoint.
 *
 * Env:
 *   ELEVENLABS_API_KEY   — secret, set in Vercel project settings
 *   ELEVENLABS_AGENT_ID  — the public agent id (also set in Vercel)
 */

import { NextResponse } from "next/server";

const SIGNED_URL_ENDPOINT =
  "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url";

const API_BASE =
  process.env.AGENT_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = url.searchParams.get("session_id");

  if (!sessionId || !/^[0-9a-f-]{36}$/i.test(sessionId)) {
    return NextResponse.json({ error: "session_id required" }, { status: 400 });
  }

  // Confirm the session actually exists. We hit the public resume endpoint
  // through FastAPI directly (no Auth.js cookie needed — participants are
  // anonymous). If the session is missing or expired we surface that as 404
  // / 410 rather than minting an URL that's wired to nothing.
  const probe = await fetch(`${API_BASE}/api/saas/r/sessions/${sessionId}`);
  if (probe.status === 404) {
    return NextResponse.json({ error: "session not found" }, { status: 404 });
  }
  if (probe.status === 410) {
    return NextResponse.json({ error: "session expired" }, { status: 410 });
  }
  if (!probe.ok) {
    return NextResponse.json(
      { error: `upstream session check failed (${probe.status})` },
      { status: 502 }
    );
  }

  const apiKey = process.env.ELEVENLABS_API_KEY;
  const agentId = process.env.ELEVENLABS_AGENT_ID;
  if (!apiKey || !agentId) {
    return NextResponse.json(
      { error: "Voice not configured (missing ElevenLabs env vars)" },
      { status: 503 }
    );
  }

  const resp = await fetch(
    `${SIGNED_URL_ENDPOINT}?agent_id=${encodeURIComponent(agentId)}`,
    { headers: { "xi-api-key": apiKey } }
  );
  if (!resp.ok) {
    const body = await resp.text().catch(() => "");
    return NextResponse.json(
      { error: `ElevenLabs error ${resp.status}: ${body.slice(0, 200)}` },
      { status: 502 }
    );
  }
  const { signed_url } = (await resp.json()) as { signed_url: string };

  return NextResponse.json({
    signed_url,
    agent_id: agentId,
  });
}
