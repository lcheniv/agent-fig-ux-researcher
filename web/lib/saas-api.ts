/**
 * Thin client for the SaaS proxy at /api/saas/*.
 *
 * Browser code never talks to FastAPI directly — it goes through the proxy
 * at web/app/api/saas/[...path]/route.ts, which injects the Auth.js session
 * token. So all paths here are relative.
 */

export type Project = {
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
};

export type PreviewMessage = { role: "assistant" | "user"; content: string };

export type PreviewResponse = {
  message: string;
  should_close: boolean;
  detected_name: string | null;
  detected_role: string | null;
  question_number: number;
  preview: boolean;
};

export type SessionSummary = {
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

export type SessionDetail = SessionSummary & {
  transcript_summary: string | null;
  feedback_text: string | null;
  expires_at: string;
};

export type TranscriptMessage = {
  role: "assistant" | "user";
  content: string;
  theme_tags: string[];
  created_at: string;
};

async function call<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const resp = await fetch(`/api/saas${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  if (!resp.ok) {
    let detail = `${resp.status} ${resp.statusText}`;
    try {
      const body = await resp.json();
      detail = body.detail || body.error || detail;
    } catch {
      // body wasn't JSON — leave detail as-is
    }
    throw new Error(detail);
  }
  if (resp.status === 204) return undefined as unknown as T;
  return (await resp.json()) as T;
}

export const saasApi = {
  listProjects: () => call<{ projects: Project[] }>("/projects"),
  getProject: (slug: string) => call<Project>(`/projects/${slug}`),
  createProject: (body: Partial<Project>) =>
    call<Project>("/projects", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateProject: (slug: string, body: Partial<Project>) =>
    call<Project>(`/projects/${slug}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteProject: (slug: string) =>
    call<void>(`/projects/${slug}`, { method: "DELETE" }),
  previewProject: (slug: string, body: {
    messages: PreviewMessage[];
    participant_role?: string | null;
    participant_name?: string | null;
    language?: string;
  }) =>
    call<PreviewResponse>(`/projects/${slug}/preview`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listSessions: (
    slug: string,
    opts: { status?: string; limit?: number; offset?: number } = {},
  ) => {
    const q = new URLSearchParams();
    if (opts.status) q.set("status_filter", opts.status);
    if (opts.limit != null) q.set("limit", String(opts.limit));
    if (opts.offset != null) q.set("offset", String(opts.offset));
    const qs = q.toString();
    return call<{
      sessions: SessionSummary[];
      total: number;
      limit: number;
      offset: number;
    }>(`/projects/${slug}/sessions${qs ? `?${qs}` : ""}`);
  },
  getSession: (slug: string, id: string) =>
    call<{ session: SessionDetail; messages: TranscriptMessage[] }>(
      `/projects/${slug}/sessions/${id}`,
    ),
};
