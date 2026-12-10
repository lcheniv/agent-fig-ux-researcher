# Phase 1 — Teaching Notes

Concepts that are load-bearing for the SaaS rebuild. Refer back here when
something in `agents/saas/` or `web/auth.ts` feels mysterious.

---

## Backend — 5 ideas

### 1. Multi-tenancy lives in the schema, not the code

Every project-scoped table (`saas_sessions`, `contacts`, `saas_insights`,
etc.) carries a `project_id`. Every project carries `org_id`. The reason this
matters: **isolation enforced by foreign keys + WHERE clauses is
unbreakable**. A developer can't accidentally leak data across orgs because
the query physically can't find rows without the right join.

Compare to the single-tenant pilot code at `agents/interview/session_store.py` — it has
`config_name` as a string column. That works for one tenant but couldn't
tell you "is this row owned by org X." That's the whole reason for the
rewrite.

The pattern: **the FK chain is your safety belt**. `saas_messages →
saas_sessions → projects → organizations → users`. Every API call resolves
`current_user → current_org` first, then every query filters by that org.

### 2. Two kinds of tokens, two purposes — never confuse them

- **JWT (`mint_session_jwt`)** = session identity. Self-contained, signed,
  stateless. Anyone holding it is "logged in." Lives ~7 days. We don't
  store JWTs in the DB — verification = checking the signature.
- **Opaque tokens (`mint_opaque_token`)** = single-use capabilities. Magic
  links, email verification, password resets, invite tokens. We **store
  them hashed** in `auth_tokens` (just like passwords) so a DB leak doesn't
  compromise live links. The user clicks → we hash the raw token from the
  URL → look up the hashed value → mark consumed.

Why both? JWTs are great for "you are X" but bad for "this specific action
was authorized once" — you can't revoke a JWT cheaply. Opaque tokens are
the opposite. Use the right tool for each job.

### 3. Argon2 over bcrypt

`agents/saas/auth.py:hash_password` uses Argon2id (the password-hashing
standard since 2015). It's memory-hard, so GPU brute-force attacks are slow
even with cheap hashing hardware. Never store passwords plaintext. Never
use `md5` or `sha256` for passwords (they're designed to be fast — bad
property here). Argon2 + `argon2-cffi` is the modern default.

### 4. Env-gated mounting

In `api/server.py`:

```python
if saas_db_configured():
    app.include_router(saas_auth_router, prefix="/api/saas/auth")
```

This is the same pattern as Sentry. The principle: **a missing config
should produce a quiet, working system, not a crash**. Your existing
Agent-Fig server still boots without `DATABASE_URL`. The SaaS surface just
doesn't exist yet. That keeps local dev, CI, and gradual rollout painless.

### 5. Alembic = source of truth for schema

`alembic/versions/20260513_0000_0001_initial_saas_schema.py` is now
revision `0001`. From now on, **never edit a table by hand in prod**. You
generate a new revision (`alembic revision -m "add foo"`), it generates a
diff against your `models.py`, you review + commit the migration, and
`alembic upgrade head` applies it everywhere (dev, staging, prod).

This solves the problem the rest of the codebase has — look at
`agents/interview/session_store.py:96-106`, it has try/except blocks "in
case the column exists." That's how single-tenant prototypes work. For
SaaS you need atomic, versioned, reversible schema changes. That's
Alembic.

### Bonus — the "personal org on signup" pattern

When a user signs up, `agents/saas/users.py:signup_user` creates **three
rows**: a `User`, an `Organization` (their personal workspace), and an
`OrgMember` linking them as `OWNER`. We do this even for single-user
accounts because:

- It future-proofs collaboration (invite teammates → just add `OrgMember`
  rows)
- Billing attaches to orgs, not users (one user, many orgs is real —
  agency model)
- Quota enforcement is org-level (3 free projects per org, not per user)

This is the same pattern Linear, Vercel, and Figma use. Pay the schema
cost once.

---

## Web — 4 ideas

### 1. The Auth.js v5 trust pattern — two JWTs, one cookie

Look at `web/auth.ts` carefully. We have **two layers of identity**:

- **Auth.js session JWT** → lives in the browser cookie
  (`authjs.session-token`). Signed with `NEXTAUTH_SECRET`. Auth.js manages
  this entirely.
- **FastAPI session JWT** → minted by `agents/saas/auth.py:mint_session_jwt`.
  Signed with `JWT_SECRET`. Stored *inside* the Auth.js session as
  `session.backendToken`.

Why both? **Auth.js gives us a smooth front-door experience** (Google
OAuth, magic links, redirect handling) but Next.js can't query Postgres
from middleware (edge runtime, no asyncpg). So we delegate user
verification to FastAPI and let it issue a JWT we can show as Bearer auth
on every backend call.

The handshake: when a user logs in, Auth.js's `Credentials.authorize`
(`web/auth.ts:79`) calls `POST /api/saas/auth/login`. FastAPI returns
`{ token, user, org }`. Auth.js stuffs `token` into its session JWT via
the `jwt()` and `session()` callbacks (`web/auth.ts:150-178`). From then
on, the browser cookie carries everything, but the FastAPI JWT never
reaches client-side JavaScript.

### 2. The proxy route is the security boundary

`web/app/api/saas/[...path]/route.ts` is the only path browser→FastAPI
traffic flows through. Browser code never sees `AGENT_API_URL` or
`backendToken`. The proxy:

1. Reads the Auth.js session via `auth()` (server-side, secure)
2. Pulls `session.backendToken`
3. Forwards to FastAPI with `Authorization: Bearer <token>`

This is the same pattern the existing single-tenant pilot code uses with `X-Agent-Key`
— but generalized for per-user identity. The principle: **secrets live on
the server, never in the client bundle**. If a frontend dev ever tries to
call FastAPI directly from a React component, they can't — the URL isn't
exposed.

### 3. Streaming through the proxy

The proxy detects streaming endpoints (`STREAMING_PATHS` const) and
returns the upstream `body` stream verbatim with `Cache-Control: no-cache,
no-store` and `X-Accel-Buffering: no`. That's the same recipe the existing
AI-OS uses for SSE.

Why this matters for Phase 5: when a participant has a conversation with
the AI conductor, every word streams token-by-token through this exact
proxy. If we accidentally buffer (the default for many proxies), the UX
dies — the assistant feels frozen for 3-4 seconds per turn instead of
typing live. Setting `X-Accel-Buffering: no` defeats Nginx's default
buffering on the Railway side.

### 4. Middleware gates by cookie presence, not signature

The middleware update at `web/middleware.ts:81-93` checks
`req.cookies.get("authjs.session-token")` — it does NOT verify the
cookie's signature. Two reasons:

- **Edge runtime can't import Auth.js's full crypto** without bundle bloat
- **The authoritative check happens at FastAPI**
  (`agents/saas/auth.py:current_user`) when the proxy forwards a request

This is "defense in depth" — middleware is the cheap first filter
(redirects unauthenticated users away from `/app/*` pages so they never
see the loading shell), and FastAPI is the cryptographic gate (no JWT, no
data). A user with a forged cookie can navigate to `/app` but every API
call returns 401 — they see an empty app shell, nothing more.

The legacy single-tenant admin gate at `web/middleware.ts:81+` still works
unchanged — it does full HMAC verification because the admin cookie is
its own auth system, independent of the SaaS layer.
