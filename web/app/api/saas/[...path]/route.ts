/**
 * SaaS proxy — single catch-all that forwards browser requests to FastAPI.
 *
 * Browser flow:
 *   Browser → /api/saas/projects (no Authorization header — relies on Auth.js cookie)
 *           → this proxy reads the Auth.js session → extracts session.backendToken
 *           → forwards to FastAPI as Authorization: Bearer <backendToken>
 *
 * Why route through here instead of letting the browser call FastAPI directly?
 *   1. Hides the FastAPI URL from the browser bundle
 *   2. Keeps the backend JWT in an httpOnly cookie (never in JS-accessible storage)
 *   3. Lets us add per-route rate limits, retries, or feature flags in one place
 *   4. Stream-compatible — copies the response body verbatim, including SSE
 *
 * Public endpoints (no auth) live under `/api/saas/auth/*` which is also
 * forwarded here. The auth_router decides whether to require Bearer auth.
 */

import { NextRequest, NextResponse } from "next/server";

import { auth } from "@/auth";

const API_BASE =
  process.env.AGENT_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

// Streaming endpoints — don't buffer. Keep the chunked transfer-encoding intact.
const STREAMING_PATHS = ["/r/", "/sessions/", "/synthesize", "/message"];

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const target = `${API_BASE}/api/saas/${path.join("/")}${req.nextUrl.search}`;
  const session = await auth();

  const headers = new Headers();
  // Copy whitelisted request headers
  const ct = req.headers.get("content-type");
  if (ct) headers.set("content-type", ct);
  const accept = req.headers.get("accept");
  if (accept) headers.set("accept", accept);

  if (session?.backendToken) {
    headers.set("authorization", `Bearer ${session.backendToken}`);
  }

  const method = req.method.toUpperCase();
  const init: RequestInit = {
    method,
    headers,
    redirect: "manual",
  };
  if (method !== "GET" && method !== "HEAD") {
    init.body = await req.arrayBuffer();
  }

  const upstream = await fetch(target, init);

  // Stream-preserving response for SSE & file downloads
  const isStream = STREAMING_PATHS.some((p) => target.includes(p));
  if (isStream) {
    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "text/event-stream",
        "Cache-Control": "no-cache, no-store, must-revalidate",
        "X-Accel-Buffering": "no",
      },
    });
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((v, k) => {
    if (k.toLowerCase() === "transfer-encoding") return;
    responseHeaders.set(k, v);
  });

  return new NextResponse(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
