"""
agents.shared — Foundation layer shared by every agent.

Exports:
    get_llm()           → Unified LLM factory with cost tiers
    ModelTier           → Enum of cost/capability tiers
    get_system_prompt() → Layered system-prompt builder
    Perspective         → Enum of optional domain perspective layers
"""

from .constitution import Perspective, get_system_prompt
from .llm import ModelTier, get_llm

__all__ = ["get_llm", "ModelTier", "get_system_prompt", "Perspective"]
