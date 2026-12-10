/**
 * Auth.js v5 configuration for the Agent-Fig Research SaaS.
 *
 * Trust model:
 *   - Auth.js owns the browser session cookie.
 *   - FastAPI owns the user database + mints its own Bearer JWT.
 *   - The FastAPI JWT is stored inside the Auth.js session (as `backendToken`).
 *     The proxy route at /api/saas/[...path]/route.ts extracts it and forwards
 *     to FastAPI as Authorization: Bearer <token>. Browser never sees the token.
 *
 * Providers:
 *   - "credentials" with two modes:
 *       mode="password" → email + password → POST /api/saas/auth/login
 *       mode="magic"    → opaque token from email → GET /api/saas/auth/verify
 *   - "google" → exchanges Google id_token via POST /api/saas/auth/oauth/google
 */

import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";

const API_BASE =
  process.env.AGENT_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

type BackendSession = {
  token: string;
  user: { id: string; email: string; name: string | null; email_verified: boolean };
  org: { id: string; name: string; slug: string; plan_tier: string };
};

declare module "next-auth" {
  interface Session {
    backendToken?: string;
    user: {
      id?: string;
      email?: string | null;
      name?: string | null;
      orgSlug?: string;
      orgName?: string;
      planTier?: string;
      emailVerified?: boolean;
    } & DefaultSession["user"];
  }
  interface User {
    backendToken?: string;
    orgSlug?: string;
    orgName?: string;
    planTier?: string;
    emailVerified?: boolean;
  }
}

async function callBackend(path: string, init: RequestInit): Promise<BackendSession> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`backend ${res.status}: ${text || res.statusText}`);
  }
  return (await res.json()) as BackendSession;
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  session: { strategy: "jwt" },
  trustHost: true,
  pages: {
    signIn: "/login",
    error: "/login",
  },
  providers: [
    Credentials({
      id: "credentials",
      name: "Email",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        mode: {}, // "password" | "magic"
        token: {},
      },
      async authorize(creds) {
        const mode = (creds?.mode as string) || "password";
        try {
          let result: BackendSession;
          if (mode === "magic" || mode === "verify_email") {
            // Both magic-link sign-in and email verification use the same
            // /auth/verify endpoint; the only difference is the token's purpose.
            // Sharing the code path means a successful verify lands the user
            // straight in /app, even if they clicked the email on a different
            // device than they signed up on (no pre-existing Auth.js cookie).
            const token = creds?.token as string;
            if (!token) return null;
            const purpose = mode === "verify_email" ? "verify_email" : "magic_link";
            const params = new URLSearchParams({ token, purpose });
            const res = await fetch(`${API_BASE}/api/saas/auth/verify?${params}`);
            if (!res.ok) return null;
            result = (await res.json()) as BackendSession;
          } else {
            result = await callBackend("/api/saas/auth/login", {
              method: "POST",
              body: JSON.stringify({
                email: creds?.email,
                password: creds?.password,
              }),
            });
          }
          return {
            id: result.user.id,
            email: result.user.email,
            name: result.user.name,
            backendToken: result.token,
            orgSlug: result.org.slug,
            orgName: result.org.name,
            planTier: result.org.plan_tier,
            emailVerified: result.user.email_verified,
          };
        } catch (e) {
          console.warn("auth.authorize failed:", (e as Error).message);
          return null;
        }
      },
    }),
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          }),
        ]
      : []),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "google" && profile) {
        try {
          const result = await callBackend("/api/saas/auth/oauth/google", {
            method: "POST",
            body: JSON.stringify({
              id_token: account.id_token,
              email: profile.email,
              name: profile.name,
              google_sub: profile.sub,
            }),
          });
          user.backendToken = result.token;
          user.id = result.user.id;
          user.orgSlug = result.org.slug;
          user.orgName = result.org.name;
          user.planTier = result.org.plan_tier;
          user.emailVerified = result.user.email_verified;
        } catch (e) {
          console.warn("auth.google.exchange failed:", (e as Error).message);
          return false;
        }
      }
      return true;
    },
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.backendToken = (user as { backendToken?: string }).backendToken;
        token.uid = (user as { id?: string }).id;
        token.orgSlug = (user as { orgSlug?: string }).orgSlug;
        token.orgName = (user as { orgName?: string }).orgName;
        token.planTier = (user as { planTier?: string }).planTier;
        token.emailVerified = (user as { emailVerified?: boolean }).emailVerified;
      }
      // useSession().update({ user: {...} }) flows in here with trigger="update".
      // We merge whitelisted fields into the JWT so the cookie reflects
      // freshly-confirmed state (email verification, org switch, etc.) without
      // requiring a full sign-out/sign-in cycle.
      if (trigger === "update" && session?.user) {
        const u = session.user as Record<string, unknown>;
        if (typeof u.emailVerified === "boolean") token.emailVerified = u.emailVerified;
        if (typeof u.orgSlug === "string") token.orgSlug = u.orgSlug;
        if (typeof u.orgName === "string") token.orgName = u.orgName;
        if (typeof u.planTier === "string") token.planTier = u.planTier;
      }
      return token;
    },
    async session({ session, token }) {
      session.backendToken = token.backendToken as string | undefined;
      if (session.user) {
        Object.assign(session.user, {
          id: token.uid,
          orgSlug: token.orgSlug,
          orgName: token.orgName,
          planTier: token.planTier,
          emailVerified: token.emailVerified,
        });
      }
      return session;
    },
  },
});
