# Phase 2 — Teaching Notes

The wizard + project hub layer. 4 ideas worth keeping.

---

## 1. The adapter pattern — one function decouples old + new

`agents/saas/projects.py:to_interview_config()` is small but does a lot of
work conceptually. It maps a `Project` row (Postgres, multi-tenant) into
an `InterviewConfig` dataclass (the format the existing conductor expects).

```python
def to_interview_config(project: models.Project) -> InterviewConfig:
    return InterviewConfig(
        name=f"project-{project.slug}",
        agent_display_name=project.agent_display_name,
        participant_types=list(project.participant_roles_json or []),
        context_for_llm=build_context_for_llm(project),
        ...
    )
```

Why this matters: **we never had to modify the conductor**. The same
stateless engine that serves the pilot's hardcoded config now serves any
SaaS project. If we later want to add a third runtime (CLI, Slack bot,
Discord, batch jobs), they all just need an adapter to the same
`InterviewConfig`. The conductor stays the single source of truth for
"how does an interview run."

This is the **Hexagonal Architecture / Ports & Adapters** pattern. The
engine is the core; configs are inputs; storage is an adapter; the API
is an adapter. Each layer doesn't know about the others.

## 2. Server components fetch with auth, client components mutate

Look at the dashboard at `web/app/app/page.tsx`:

```tsx
export default async function AppDashboardPage() {
  const session = await auth();
  const projects = await listProjectsServer();
  return <ProjectCards projects={projects} />;
}
```

It's a **server component** — runs on Vercel's edge, never ships to the
browser. `listProjectsServer()` (`web/lib/saas-server.ts`) reads the
Auth.js session, pulls the backend JWT, calls FastAPI, returns data. The
browser gets pre-rendered HTML with no loading spinner.

Compare to the wizard at `web/app/app/projects/new/page.tsx` — that's a
**client component** (`"use client"` at the top) because it has
interactive state (the 5-step form). It uses `saasApi.createProject()`
(`web/lib/saas-api.ts`) which goes through the browser-facing proxy.

The rule: **server components for reads, client components for
interactions**. Reads happen at request time on the server; mutations
happen in the browser via the proxy. This is Next.js 16's killer pattern.

## 3. The preview drawer trick — engine reuse via HTTP

`/api/saas/projects/{slug}/preview` (`api/saas/projects_router.py:213`)
is the secret sauce. The user can talk to a real conductor instance with
their actual config before they invite anyone. The endpoint:

1. Loads the project from DB
2. Calls `to_interview_config()` (the adapter)
3. Instantiates `InterviewConductor(config)`
4. Calls `conductor.next_turn(messages, ...)`
5. Returns the result — **nothing is persisted**

Three principles in one endpoint:
- **Read-your-config** — the user is staring at the same AI behavior
  that real participants will get. No "trust me, it'll work."
- **Engine reuse** — we used the existing conductor (the one the pilot
  has used in production for months). Zero new ML code.
- **Ephemeral state** — no DB writes. The preview drawer is a sandbox.

This is also why the projects router catches `Exception` from
`next_turn()` and returns 502 — when an LLM provider has a hiccup, the
user gets a clear error, not a half-broken response.

## 4. Forms with one source of truth + live preview

The wizard at `web/app/app/projects/new/page.tsx` keeps **all** state in
a single `WizardState` object. The progress dots, the current step, the
live preview panel on the right — they're all derived from that one
state. No prop drilling, no `useEffect` synchronization, no stale
fields.

Plus, the live preview on the right of the wizard (the bubble showing
what the bot says first) re-renders on every keystroke without an API
call — we substitute `{agent_name}` client-side because we can. The
heavy LLM call only happens when the user clicks "Preview interview"
on the project hub after creation.

Cheap signal (text substitution) on every keystroke. Expensive signal
(real conductor turn) only when explicitly invoked. That's the budget
discipline that keeps a polished SaaS feeling fast.
