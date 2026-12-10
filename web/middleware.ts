/**
 * Next.js Edge Middleware — route gating for the UX researcher app.
 *
 *  - "/" redirects to the marketing landing at /research.
 *  - /app/* (the researcher dashboard) requires an Auth.js session cookie.
 *
 * The cookie is only checked for presence here: verifying Auth.js's signature
 * at the edge would need its internal helpers. The authoritative check happens
 * server-side, where every dashboard API call is forwarded to FastAPI with the
 * backend JWT and rejected there if the session is invalid.
 */

import { NextRequest, NextResponse } from "next/server";

// Auth.js v5 default cookie names (http vs https).
const SESSION_COOKIE_NAMES = ["authjs.session-token", "__Secure-authjs.session-token"];

export function middleware(req: NextRequest): NextResponse {
  const { pathname } = req.nextUrl;

  if (pathname === "/") {
    return NextResponse.redirect(new URL("/research", req.url));
  }

  if (pathname.startsWith("/app")) {
    const hasSession = SESSION_COOKIE_NAMES.some((name) => req.cookies.get(name)?.value);
    if (!hasSession) {
      const loginUrl = new URL("/login", req.url);
      loginUrl.searchParams.set("next", pathname);
      return NextResponse.redirect(loginUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/app/:path*"],
};
