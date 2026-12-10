# Phase 3 — Teaching Notes

The participant runtime layer. 5 ideas worth keeping.

---

## 1. The session store doesn't know about HTTP

`agents/saas/sessions.py` is 11 functions. None of them know what a
request looks like. They take an `AsyncSession`, some keyword args, and
return ORM rows or domain objects.

```python
async def append_message(
    db: AsyncSession,
    *,
    session: models.SaasSession,
    role: str,
    content: str,
    theme_tags: list[str] | None = None,
) -> models.SaasMessage:
    ...
```

That's it. No `request`, no `Depends`, no Pydantic. Which means three
different surfaces can call into it:

- The public participant router (`api/saas/interview_router.py`)
- The owner read-back endpoints (`api/saas/projects_router.py`)
- A future CLI, batch job, or Slack bot that needs to start a session

Each adapter does its own auth, parses its own input, and translates
results into whatever wire format it owes the caller. The store stays
pure data access. This is exactly the same hexagonal pattern the
conductor already uses — the same shape, one layer down.

## 2. Two callers, two scoping rules

The participant only knows their `session_id`. The owner only knows
their `org` and a `project_slug`. So the store exposes two flavors of
the same lookup:

```python
# Participant — bare lookup, no scope check
async def get_session(db, *, session_id: uuid.UUID) -> SaasSession | None

# Owner — only returns the row if it belongs to this project
async def get_session_for_project(
    db, *, project_id: uuid.UUID, session_id: uuid.UUID,
) -> SaasSession | None
```

A 122-bit UUIDv4 session_id is the participant's "credential" — guessing
one is computationally infeasible. The owner's scope check is paranoia
on top of the JWT: even if a bug in routing leaked a session_id from
another tenant, the `project_id` filter would still return `None`.

Two functions instead of one because **defense in depth means the rule
should be visible in the type signature, not hidden inside the caller**.

## 3. The SSE protocol is shared between two routers

The single-tenant interview router at `api/interview_router.py:434` and
the new SaaS router at `api/saas/interview_router.py:255` emit byte-for-byte
identical SSE frames:

```
data: {"type":"chunk","content":"Hi! Let's start..."}\n\n
data: {"type":"done","should_close":false,"question_number":1,"options":[],"session_id":"..."}\n\n
```

Why this matters: the participant chat UI at `web/app/r/c/[sessionId]`
is a 330-line component that knows how to render a chat and parse this
SSE stream. The single-tenant chat at `web/app/interview/[sessionId]`
is 2,295 lines of richer features (referrals, batch tracking, document
upload, insight cards). Both speak the same wire protocol, so we could
swap which UI is shown without touching the backend — or build a third
UI tomorrow (mobile, Slack thread, voice) that consumes the exact same
events.

The hard work was deciding the SSE shape in Phase 0. The discipline now
is to never let it drift.

## 4. The order of operations in `/message` is load-bearing

```python
# 1. Persist the user message FIRST
await sessions.append_message(db, session=session, role="user", content=...)

# 2. Snapshot everything the conductor needs WHILE the session is attached
conductor_messages = sessions.to_conductor_messages(msg_rows)
participant_name = session.participant_name
participant_role = session.participant_role

# 3. Run the conductor in a thread (sync LLM call)
response = await loop.run_in_executor(None, _run_conductor)

# 4. On failure, DELETE the user message and 503
except Exception:
    await db.delete(msg_rows[-1]); await db.flush()
    raise HTTPException(503, ...)
```

Three traps this avoids:

- **DetachedInstanceError**. `Depends(get_session)` commits on exit. If
  the executor function read `session.participant_name` inside the
  thread, the session would already be closed. So we snapshot to local
  vars first.
- **Double-recorded messages on retry**. If we kept the user message
  around after an LLM failure, the next retry would record it twice. So
  we roll back on failure.
- **Orphan participant turns**. If we deferred persisting the user
  message until after a successful LLM call, a crash mid-LLM-call would
  lose their input entirely.

The pattern is: persist what the user did, then try the side effect,
then roll back on failure. Same pattern as the Phase 2 preview drawer's
502-on-LLM-error, just with a write to undo.

## 5. The hub stays a server component; the share link doesn't have to

`web/app/app/projects/[slug]/page.tsx` is a Next.js server component —
the data fetch (`getProjectServer` + `listSessionsServer`) happens on
the edge, the HTML arrives pre-rendered, no spinner on first paint.

But the **copy-to-clipboard** button needs `useState` for the "Copied!"
flash and `navigator.clipboard` for the actual copy. So that one piece
gets its own client component file (`share-link.tsx`) and the server
component renders `<ShareLink url={...} />`.

This is the right granularity. People over-correct and either make
everything a client component (losing the fast first paint) or duck the
interactive bits entirely (clunky UX). The Next.js 16 model says: keep
the shell on the server, ship a tiny island of JS for the interactive
piece, hand it the data it needs as plain props. The hub's first paint
is one DB round-trip + one render; the share-link island is ~70 lines
of JS, parsed lazily.

## What's deliberately NOT here

- **Email invitations.** Right now sharing = paste a link. Phase 4 will
  add the `Contact` flow that uses the schema's `Invitation` table.
- **Insights generation from SaaS sessions.** The schema has
  `saas_insights`, but the pipeline that fills it is Phase 5. For now
  the owner sees raw transcripts.
- **Status filter UI.** The backend supports it, the frontend doesn't
  expose it yet. Add a query-string filter when there are enough
  sessions per project to need it.
