"""
UX researcher — multi-tenant data + auth layer.

  agents/interview/  → stateless interview engine (conductor, question guide)
  agents/saas/       → tenants, users, projects, contacts, sessions (Postgres)

The engine knows nothing about tenants: each request loads a Project from
Postgres, converts it to an InterviewConfig, and hands it to the conductor.
"""
