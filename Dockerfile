# UX researcher API image.
#   • Postgres only (no SQLite, no scraping, no browser deps)
#   • Runs Alembic migrations, then boots api.saas_server
#
FROM python:3.12-slim AS builder

RUN pip install --no-cache-dir "uv>=0.6"

WORKDIR /app

# Copy dependency manifests FIRST — Docker layer caching means deps only
# reinstall when uv.lock changes.
COPY pyproject.toml uv.lock ./

# Create a virtualenv at /app/.venv and install all production deps.
#   --frozen : fail if uv.lock doesn't match pyproject.toml
#   --no-dev : skip dev-only dependencies
RUN uv venv /app/.venv && \
    VIRTUAL_ENV=/app/.venv uv sync --frozen --no-dev


# ── Stage 2: slim runtime ─────────────────────────────────────────────────────
FROM python:3.12-slim AS runtime

WORKDIR /app

# Copy the pre-built venv.
COPY --from=builder /app/.venv /app/.venv

# Copy ONLY what the SaaS server needs to import.
#   agents/saas      — Postgres models, project + session stores, email
#   agents/shared    — llm, log, config, ratelimit, constitution (lazy-imports
#                      Mem0/ChromaDB so they're never loaded by the SaaS app)
#   agents/interview — conductor.py + config.py + questions.py — the stateless
#                      engine the SaaS layer reuses
#   api/saas         — the SaaS routers
#   api/saas_server  — the slim ASGI app
#   alembic          — migrations (run via `alembic upgrade head` on boot)
#
# We do NOT copy: agents/orchestrator, agents/integrations, agents/research,
# agents/learning, agents/interview/synthesis/*, agents/coaching,
# agents/health, agents/social, agents/drive, agents/logistics,
# agents/pipeline, agents/slack_bot, agents/optimizer, api/*_router.py for
# non-SaaS routers, api/server.py, main.py.
COPY agents/__init__.py ./agents/__init__.py
COPY agents/saas/ ./agents/saas/
COPY agents/shared/ ./agents/shared/
COPY agents/interview/__init__.py ./agents/interview/__init__.py
COPY agents/interview/config.py ./agents/interview/config.py
COPY agents/interview/conductor.py ./agents/interview/conductor.py
COPY agents/interview/questions.py ./agents/interview/questions.py
COPY api/__init__.py ./api/__init__.py
COPY api/saas/ ./api/saas/
COPY api/saas_server.py ./api/saas_server.py
COPY alembic/ ./alembic/
COPY alembic.ini ./alembic.ini
COPY prompts/ ./prompts/

ENV PATH="/app/.venv/bin:$PATH"
ENV PYTHONPATH="/app"
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

EXPOSE 8000

# On every deploy: apply pending migrations, then start the SaaS app.
# Migrations are idempotent (Alembic tracks applied revisions in the DB), so
# this is safe to run on every container start.
CMD ["sh", "-c", "alembic upgrade head && uvicorn api.saas_server:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1"]
