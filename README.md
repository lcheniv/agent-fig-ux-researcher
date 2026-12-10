# Agent-Fig UX Researcher

An AI user-research interviewer. A researcher describes what they want to learn; an AI conducts the
interviews with participants by chat (or voice); the researcher reviews transcripts per project.
It ships as a multi-tenant web app (product name in the UI: **Nanodwarf**).

Extracted from a larger private project as a reference implementation. The interesting parts are the
**approach**, described below, more than the product.

```
Researcher (Next.js /app)                Participant (Next.js /r/...)
        │  Auth.js session                        │  public link, no account
        ▼                                         ▼
  /api/saas/[...path]  ── server-side proxy, adds backend JWT ──►  FastAPI (api/saas_server.py)
                                                                      │
                          Postgres (tenants, projects, sessions) ◄────┤
                                                                      ▼
                                                     InterviewConductor (LangChain → Claude)
```

## The approach

### 1. A stateless interview engine, configured per request
`agents/interview/conductor.py` knows nothing about tenants or databases. Each turn it receives an
`InterviewConfig` (`agents/interview/config.py`), the message history and the turn count, and returns
the next message plus structured signals. In the multi-tenant app every request loads the `Project`
row and converts it with `to_interview_config()` (`agents/saas/projects.py`), so one engine serves
any number of studies with zero code changes.

### 2. Layered system prompts
`agents/shared/constitution.py` assembles the conductor's prompt from layers:
role identity → shared principles (`prompts/constitution.md`) → domain perspective
(`prompts/perspectives/product.md`) → project context and research goals → a role-specific question
guide. Each file layer is optional. The question guide (`agents/interview/questions.py`) follows a
fixed discovery arc (warmup → pain points → feature appetite → priority → close) and is explicitly
framed as *inspiration, not a script*, so the model follows up on what the participant actually says.

### 3. Structured signals inside natural replies
The model is asked to append machine-readable tags such as `[NAME:...]` and `[ROLE:...]` to its replies.
The conductor strips them before the participant sees the message and uses them to update the
session. That lets one LLM call both converse and extract, instead of a second extraction pass.

### 4. Pacing and closing
The conductor tracks question count against `questions_per_session` and injects a control message as
the interview nears its target, so it winds down gracefully. Participants can choose to keep going
(`force_continue`).

### 5. Cost-tiered model routing
`agents/shared/llm.py` maps tiers (`standard`, `deep`, `fast`, `local`) to providers. The text
conductor defaults to Claude Sonnet for tone; voice mode uses a fast tier to stay inside the voice
provider's round-trip budget. Switch with `SAAS_CONDUCTOR_TIER` / `SAAS_VOICE_TIER`.

### 6. Tenancy and data handling
Every dashboard query is scoped by the authenticated org (`current_org` in `agents/saas/auth.py`).
The backend JWT never reaches browser JavaScript: it lives inside the Auth.js session and is attached
server-side by the `/api/saas/[...path]` proxy. Contacts are soft-deleted, participant consent is
timestamped, and logs carry IDs, not transcript content.

## Run it locally

Requirements: Python 3.12+, [uv](https://docs.astral.sh/uv/), Node 20+, Postgres 16, an Anthropic API key.

```bash
# API
createdb ux_researcher
cp .env.example .env            # fill DATABASE_URL, JWT_SECRET, ANTHROPIC_API_KEY
uv sync
uv run alembic upgrade head
PYTHONPATH=. uv run uvicorn api.saas_server:app --port 8000

# Web (second terminal)
cd web
cp .env.example .env.local      # fill AUTH_SECRET
npm install
npm run dev                     # http://localhost:3000
```

Sign up at `/signup`. Without `RESEND_API_KEY`, the verification email is printed to the API logs.
Create a project, then open its participant link (`/r/<org>/<project>`) to run an interview.

Tests: `PYTHONPATH=. uv run --group dev pytest`. The auth integration tests run when `DATABASE_URL` is set.

## Layout

| Path | What it is |
|---|---|
| `agents/interview/` | Stateless engine: conductor, config, question guide |
| `agents/saas/` | Multi-tenant data layer: models, auth, projects, contacts, sessions, email |
| `agents/shared/` | LLM tier factory, layered prompts, logging, rate limiting |
| `api/saas/` | FastAPI routers: auth, projects, contacts, participant runtime, voice |
| `alembic/` | Postgres migrations |
| `prompts/` | Shared principles and perspective layers for the system prompt |
| `web/` | Next.js app: landing, auth, researcher dashboard, participant chat |
| `docs/saas/` | Design notes: tenancy, auth handshake, participant runtime |

## Status

A reference implementation, not a maintained product. Voice mode (ElevenLabs Conversational AI) is
wired end to end but was not reliable at the time of extraction. Insight synthesis is not part of
this extract.
