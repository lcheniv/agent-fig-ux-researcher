/**
 * Server-side SaaS fetcher — for use inside Next.js server components.
 *
 * Mirrors what /api/saas/[...path]/route.ts does for browser requests, but
 * called directly so we can render with data instead of waiting on a
 * client-side useEffect.
 */

import { auth } from "@/auth";

const API_BASE =
  process.env.AGENT_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const session = await auth();
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  if (session?.backendToken) {
    headers.set("authorization", `Bearer ${session.backendToken}`);
  }
  const resp = await fetch(`${API_BASE}/api/saas${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => "");
    throw new Error(`SaaS API ${resp.status}: ${txt || resp.statusText}`);
  }
  if (resp.status === 204) return undefined as unknown as T;
  return (await resp.json()) as T;
}

export type ProjectSummary = {
  id: string;
  name: string;
  slug: string;
  status: "draft" | "active" | "archived";
  created_at: string;
  updated_at: string;
  participant_roles: string[];
  research_goals: string;
};

export async function listProjectsServer(): Promise<ProjectSummary[]> {
  const { projects } = await call<{ projects: ProjectSummary[] }>("/projects");
  return projects;
}

export type SessionSummaryServer = {
  id: string;
  status: "active" | "complete" | "expired" | "abandoned";
  participant_name: string | null;
  participant_role: string | null;
  language: string;
  message_count: number;
  feedback_rating: number | null;
  created_at: string;
  completed_at: string | null;
};

export async function listSessionsServer(
  slug: string,
  opts: { status?: string; limit?: number } = {},
) {
  const q = new URLSearchParams();
  if (opts.status) q.set("status_filter", opts.status);
  if (opts.limit != null) q.set("limit", String(opts.limit));
  const qs = q.toString();
  return call<{
    sessions: SessionSummaryServer[];
    total: number;
    limit: number;
    offset: number;
  }>(`/projects/${slug}/sessions${qs ? `?${qs}` : ""}`);
}

export async function getSessionServer(slug: string, id: string) {
  return call<{
    session: SessionSummaryServer & {
      transcript_summary: string | null;
      feedback_text: string | null;
      expires_at: string;
    };
    messages: Array<{
      role: "assistant" | "user";
      content: string;
      theme_tags: string[];
      created_at: string;
    }>;
  }>(`/projects/${slug}/sessions/${id}`);
}

export type ContactStatus =
  | "pending"
  | "invited"
  | "started"
  | "completed"
  | "opted_out";

export type ContactRow = {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  role: string | null;
  segment: string | null;
  status: ContactStatus;
  invited_at: string | null;
  completed_at: string | null;
  created_at: string;
};

export async function listContactsServer(
  slug: string,
  opts: { status?: ContactStatus; limit?: number; offset?: number } = {},
) {
  const q = new URLSearchParams();
  if (opts.status) q.set("status_filter", opts.status);
  if (opts.limit != null) q.set("limit", String(opts.limit));
  if (opts.offset != null) q.set("offset", String(opts.offset));
  const qs = q.toString();
  return call<{
    contacts: ContactRow[];
    total: number;
    limit: number;
    offset: number;
  }>(`/projects/${slug}/contacts${qs ? `?${qs}` : ""}`);
}

export async function getProjectServer(slug: string) {
  return call<{
    id: string;
    name: string;
    slug: string;
    status: "draft" | "active" | "archived";
    agent_display_name: string;
    agent_purpose: string;
    intro_message: string;
    audience_context: string;
    research_goals: string;
    participant_roles: string[];
    insight_categories: string[];
    language_default: string;
    session_duration_minutes: number;
    questions_per_session: number;
    synthesis_framework: string;
    brand_logo_url: string | null;
    brand_accent_hex: string | null;
    created_at: string;
    updated_at: string;
  }>(`/projects/${slug}`);
}
