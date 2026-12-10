"""
Constitution Loader — layered system prompts for every agent.

The pattern: instead of hand-writing one giant prompt per agent, each agent's
system prompt is assembled from reusable layers:

1. Role identity      — who the agent is in this call
2. Constitution       — shared values / decision framework (prompts/constitution.md)
3. Perspectives       — optional domain standards (prompts/perspectives/<name>.md)
4. Task context       — the per-call instructions supplied by the caller

Every file layer is optional: if a file is absent its section is simply
omitted, so the agent still works with only the role + task context.

Usage:
    from agents.shared.constitution import get_system_prompt, Perspective

    system_prompt = get_system_prompt(
        role="Research Interviewer",
        perspectives=[Perspective.PRODUCT],
        additional_context="Interview the participant about onboarding.",
    )
"""

from enum import Enum
from functools import lru_cache
from pathlib import Path

PROMPTS_DIR = Path(__file__).resolve().parent.parent.parent / "prompts"


class Perspective(str, Enum):
    """Domain-specific perspective files that can be layered into a prompt."""

    PRODUCT = "product"
    ENGINEERING = "engineering"
    ETHICS = "ethics"


@lru_cache(maxsize=8)
def _load_optional(path: Path) -> str:
    """Return a prompt file's text, or an empty string if it doesn't exist."""
    return path.read_text(encoding="utf-8").strip() if path.exists() else ""


def get_system_prompt(
    role: str,
    perspectives: list[Perspective] | None = None,
    additional_context: str | None = None,
) -> str:
    """
    Assemble a layered system prompt.

    Args:
        role: Human-readable role name, e.g. "Research Interviewer".
        perspectives: Domain perspective files to include, if present on disk.
        additional_context: Task-specific instructions appended last.

    Returns:
        The complete system prompt, sections separated by horizontal rules.
    """
    sections: list[str] = [f"# Your Role: {role}"]

    constitution = _load_optional(PROMPTS_DIR / "constitution.md")
    if constitution:
        sections.append("## Core Values and Decision Framework\n\n" + constitution)

    for perspective in perspectives or []:
        text = _load_optional(PROMPTS_DIR / "perspectives" / f"{perspective.value}.md")
        if text:
            sections.append(f"## {perspective.value.title()} Standards\n\n{text}")

    if additional_context:
        sections.append(f"## Task-Specific Context\n\n{additional_context}")

    return "\n\n---\n\n".join(sections)
