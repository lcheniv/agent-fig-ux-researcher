"""
InterviewConfig — Generic configuration for the Conversational Research Agent.

One dataclass describes everything that shapes an interview, so the same
conductor serves any study with zero code changes. In the multi-tenant app
each research project is converted into an InterviewConfig per request
(see agents/saas/projects.py: to_interview_config).
"""

from dataclasses import dataclass, field


@dataclass
class InterviewConfig:
    """
    Configuration for a Conversational Research Agent interview session.

    All fields that shape the agent's behavior live here — making the interview
    agent reusable across projects with zero code changes.
    """

    # ── Identity ──────────────────────────────────────────────────────────────
    name: str
    """Unique config name used as a lookup key. e.g. 'meal-kit-churn-2026'"""

    agent_display_name: str
    """Shown to participants in the UI. e.g. 'Nano'"""

    agent_purpose: str
    """One sentence shown to participants. e.g. 'learning why customers cancel their subscription'"""

    # ── Participant Types ──────────────────────────────────────────────────────
    participant_types: list[str]
    """
    Valid role types for this config. Used to:
      1. Let participants self-identify in the opening
      2. Select the right question bank
      3. Tag responses in synthesis

    Example: ['Customer', 'Cancelled customer', 'Internal stakeholder']
    """

    # ── LLM Context ───────────────────────────────────────────────────────────
    context_for_llm: str
    """
    Background context injected into the conductor's system prompt.
    Should include: company overview, product being researched, research goals,
    what's already known (from prior research), what new signals to probe for.

    Typically 300-800 tokens. The conductor reads this every turn.
    """

    # ── Session Behavior ──────────────────────────────────────────────────────
    session_duration_minutes: int = 12
    """Target session length. Used to calibrate question count and depth."""

    follow_up_depth: int = 2
    """Max consecutive follow-up questions on a single topic before moving on."""

    questions_per_session: int = 10
    """Target number of questions per session (not counting follow-ups)."""

    # ── Synthesis ─────────────────────────────────────────────────────────────
    synthesis_framework: str = "RICE"
    """
    Prioritization framework for the roadmap output.
    Options: 'RICE' (Reach × Impact × Confidence / Effort),
             'MOSCOW' (Must/Should/Could/Won't),
             'KANO' (Basic/Performance/Excitement),
             'ICE' (Impact × Confidence × Ease)
    """

    report_format: str = "saas"
    """
    Output report format. Structure: participants → themes → findings →
    feature matrix → roadmap.
    """

    # ── Session Links ─────────────────────────────────────────────────────────
    session_expiry_hours: int = 168  # 7 days
    """How long a session link stays valid after creation."""

    # ── Opening ───────────────────────────────────────────────────────────────
    opening_message_template: str = (
        "Hi! I'm {agent_name}, a research assistant gathering feedback to improve "
        "the product. This takes about 10-12 minutes and your answers "
        "help shape what gets built next.\n\n"
        "To start — what's your name, and what's your role at your company?"
    )
    """
    First message sent to participants. Use {agent_name} as a placeholder.
    The conductor will fill in the agent_display_name.
    """

    closing_message: str = (
        "That's really helpful — thank you! Your feedback goes directly into our "
        "product planning. We genuinely appreciate your time."
    )
    """Final message when the session reaches its target question count."""
