"""
LLM Factory — Unified interface to ALL language models.

Teaching: Why have a factory instead of calling models directly?
-----------------------------------------------------------------
Imagine you're building a car. You could hard-wire the engine into the chassis —
but then swapping engines requires rebuilding the car. OR you could use a standard
engine mount (an interface). Every node in the agent system is like a car body.
The factory is the engine mount. Swap models without touching agent code.

Model Tiers — The full stack (cheapest to most capable):
---------------------------------------------------------
  LOCAL    → Ollama on your machine (free, private, offline)
  FAST     → Gemini 2.0 Flash (nearly free, very fast, tool-use capable)
  STANDARD → Claude Sonnet 4.5 (best reasoning + writing quality)
  VISION   → GPT-4o (best multimodal — images, Figma, screenshots)
  DEEP     → Gemini 2.0 Pro (2M token window — entire codebases, huge docs)
  CODE     → deepseek-coder-v2 via Ollama (free, specialized for code)

ELI5 — What is a token?
------------------------
AI models don't read words like humans. They break text into chunks called tokens.
"Hello" = 1 token. "Anthropic" = 2-3 tokens. A full research report ≈ 2,000 tokens.
Your CONSTITUTION.md ≈ 3,600 tokens.

Why does this matter? Because you pay per token AND each model has a max number it
can hold at once (its "context window"). It's like a desk — the bigger the desk,
the more papers you can work with simultaneously.

Context windows by tier:
  LOCAL (llama3.2)     →  128,000 tokens  (decent desk)
  FAST (Gemini Flash)  → 1,000,000 tokens (a warehouse)
  STANDARD (Sonnet)    →  200,000 tokens  (a conference table)
  VISION (GPT-4o)      →  128,000 tokens  (a decent desk)
  DEEP (Gemini Pro)    → 2,000,000 tokens (a football field — unique to Gemini)
  CODE (deepseek)      →  128,000 tokens  (a decent desk)

Token optimization rule for all agents:
  - Only STANDARD and DEEP nodes load the full constitution (3,600 tokens)
  - FAST and LOCAL nodes get a minimal prompt — save the cost
  - Use LangSmith to see token cost per run and optimize

All calls are automatically traced in LangSmith when LANGSMITH_API_KEY is set.
"""

import os
from enum import Enum
from typing import Optional

from langchain_core.language_models import BaseChatModel

from agents.shared.config import env  # centralized .env loading


# ── Model Tiers ───────────────────────────────────────────────────────────────

class ModelTier(str, Enum):
    """
    Cost/capability tiers. Always choose the MINIMUM tier needed for the task.

    Teaching: The difference between LOCAL and VISION is ~50-100x in cost.
    An agent that processes 1,000 requests/day costs:
      LOCAL    → $0/day
      FAST     → ~$0.10/day
      STANDARD → ~$3/day
      VISION   → ~$5/day
      DEEP     → ~$7/day

    Most agent tasks (routing, classification, quick summaries) don't need
    STANDARD. Defaulting to STANDARD everywhere = burning money.
    """
    LOCAL     = "local"     # Free — Ollama on your machine. No internet needed.
    FAST      = "fast"      # Gemini 2.5 Flash — nearly free, 1M token window
    STANDARD  = "standard"  # Claude Sonnet 4.6 — primary reasoning model
    VISION    = "vision"    # GPT-4o — when you have images, screenshots, Figma
    DEEP      = "deep"      # Gemini 2.5 Pro — when docs are HUGE (whole codebases)
    CODE      = "code"      # deepseek-coder-v2 (Ollama) — specialized code model, free
    REASONING = "reasoning" # DeepSeek R1 via NVIDIA NIM — free, chain-of-thought problems


# ── LLM Factory ───────────────────────────────────────────────────────────────

def get_llm(
    tier: ModelTier = ModelTier.STANDARD,
    temperature: float = 0.0,
    model_override: Optional[str] = None,
) -> BaseChatModel:
    """
    Return the right LLM for a given tier.

    Args:
        tier:           Which cost/capability tier to use.
        temperature:    0.0 = deterministic (best for agents), 1.0 = creative.
        model_override: Bypass tier system with a specific model name string.

    Returns:
        A LangChain BaseChatModel, auto-traced by LangSmith.

    Teaching — temperature:
        Think of temperature as "how random should the model be?"
        0.0 = The model always picks the single most likely next word.
              Use for agents — you want predictable, reproducible decisions.
        1.0 = The model sometimes picks surprising words.
              Use for creative writing, brainstorming, generating ideas.
        Agents should almost always use temperature=0.0.

    Examples:
        # Free local model for simple routing
        llm = get_llm(ModelTier.LOCAL)

        # Claude for complex reasoning
        llm = get_llm(ModelTier.STANDARD)

        # Gemini for processing a 100-page PDF
        llm = get_llm(ModelTier.DEEP)

        # GPT-4o for analyzing a Figma screenshot
        llm = get_llm(ModelTier.VISION)
    """
    if model_override:
        return _build_model_by_name(model_override, temperature)

    match tier:

        case ModelTier.LOCAL:
            # Teaching: Ollama runs models locally on YOUR machine.
            # No internet, no API key, no cost. The trade-off: you need
            # the model downloaded (ollama pull llama3.2) and a capable machine.
            # Great for: routing decisions, classification, quick yes/no tasks.
            from langchain_ollama import ChatOllama
            return ChatOllama(
                model=os.getenv("DEFAULT_LOCAL_MODEL", "llama3.2"),
                base_url=os.getenv("OLLAMA_BASE_URL", "http://localhost:11434"),
                temperature=temperature,
            )

        case ModelTier.FAST:
            # Teaching: Gemini 2.5 Flash is Google's fast, near-free model.
            # What makes it special vs. Claude Haiku:
            #   1. 1 MILLION token context (vs Haiku's 200k)
            #   2. Free tier is very generous (~15 RPM, 1M tokens/day free)
            #   3. "Thinking" capability for harder structured tasks (2.5+)
            # Use for: summarization, extraction, structured output, quick routing.
            # Falls back to Claude Haiku 4.5 if no Google API key is set.
            # Google API keys always start with "AIza" — check for this to avoid
            # trying placeholder values like "your_google_key_here"
            google_key = os.getenv("GOOGLE_API_KEY", "")
            if google_key and google_key.startswith("AIza"):
                from langchain_google_genai import ChatGoogleGenerativeAI
                return ChatGoogleGenerativeAI(
                    model=os.getenv("DEFAULT_FAST_MODEL", "gemini-2.5-flash"),
                    google_api_key=google_key,
                    temperature=temperature,
                    max_output_tokens=16384,
                )
            else:
                # Fallback to Claude Haiku 4.5 until GOOGLE_API_KEY is configured.
                # Get your key free at: https://aistudio.google.com
                from langchain_anthropic import ChatAnthropic
                return ChatAnthropic(
                    model="claude-haiku-4-5-20251001",
                    api_key=os.getenv("ANTHROPIC_API_KEY"),
                    temperature=temperature,
                    max_tokens=16384,
                )

        case ModelTier.STANDARD:
            # STANDARD_PROVIDER=gemini reroutes this tier to Gemini 2.5 Flash.
            # Why: Anthropic billing outage / cost control. Gemini has a free tier
            # and is 10-20x cheaper for paid calls. Flip back by unsetting the var.
            provider = os.getenv("STANDARD_PROVIDER", "anthropic").lower()
            google_key = os.getenv("GOOGLE_API_KEY", "")
            if provider == "gemini" and google_key.startswith("AIza"):
                from langchain_google_genai import ChatGoogleGenerativeAI
                return ChatGoogleGenerativeAI(
                    model=os.getenv("STANDARD_GEMINI_MODEL", "gemini-2.5-flash"),
                    google_api_key=google_key,
                    temperature=temperature,
                    max_output_tokens=8192,
                )
            from langchain_anthropic import ChatAnthropic
            heavy_model = os.getenv("DEFAULT_HEAVY_MODEL", "claude-sonnet-4-6")
            # Claude 5+ models reject `temperature` (400 invalid_request_error);
            # only send it to the legacy 3.x / 4.x families that accept it.
            sampling: dict[str, float] = (
                {"temperature": temperature}
                if heavy_model.startswith(("claude-3", "claude-sonnet-4", "claude-opus-4", "claude-haiku-4"))
                else {}
            )
            return ChatAnthropic(
                model=heavy_model,
                api_key=os.getenv("ANTHROPIC_API_KEY"),
                max_tokens=8192,
                **sampling,
            )

        case ModelTier.VISION:
            # Teaching: GPT-4o (o = "omni") is OpenAI's flagship multimodal model.
            # "Multimodal" means it can process text + images + audio in one call.
            # When to use it:
            #   - Analyzing a Figma design screenshot
            #   - Reading a diagram or chart
            #   - Processing a whiteboard photo from a meeting
            # Note: With the meeting agent, Gemini (DEEP) may replace this
            # since Gemini also has strong vision AND the 2M context window.
            from langchain_openai import ChatOpenAI
            return ChatOpenAI(
                model="gpt-4o",
                api_key=os.getenv("OPENAI_API_KEY"),
                temperature=temperature,
                max_tokens=8192,
            )

        case ModelTier.DEEP:
            # Teaching: Gemini Pro's 2 MILLION token context window is unique.
            # To put it in perspective:
            #   - An average novel = ~100,000 tokens (Gemini fits 20 novels)
            #   - A large codebase = ~200,000 tokens (Gemini fits it ALL)
            #   - A 200-page supply chain report = Gemini reads it whole
            #
            # Why does this matter? Most AI analysis breaks large docs into
            # chunks and processes each chunk separately — losing context between
            # chunks. Gemini Pro can read everything at once, like a human expert
            # reading a full report before forming an opinion.
            #
            # Use for: entire codebases, long PDFs, full audit reports,
            # supply chain data, analyzing a whole Figma file's worth of designs.
            google_key = os.getenv("GOOGLE_API_KEY", "")
            if not (google_key and google_key.startswith("AIza")):
                raise ValueError(
                    "DEEP tier requires GOOGLE_API_KEY.\n"
                    "Get it free at https://aistudio.google.com\n"
                    "Then add GOOGLE_API_KEY=your_key to your .env file."
                )
            from langchain_google_genai import ChatGoogleGenerativeAI
            return ChatGoogleGenerativeAI(
                model=os.getenv("DEFAULT_DEEP_MODEL", "gemini-2.5-pro"),
                google_api_key=google_key,
                temperature=temperature,
                max_output_tokens=8192,
            )

        case ModelTier.CODE:
            # Teaching: deepseek-coder-v2 is a model trained specifically on code.
            # It knows 338 programming languages deeply. Unlike a general model
            # that learned code as "just another kind of text," this model's entire
            # training was optimized for understanding and generating code.
            #
            # The big advantage: it runs FREE via Ollama on your machine.
            # No API cost. No data leaves your computer (important for confidential code).
            #
            # Use for: code generation, refactoring, explaining code, debugging.
            # Will be used by the Coding Agent (Phase 5).
            from langchain_ollama import ChatOllama
            return ChatOllama(
                model=os.getenv("DEFAULT_CODE_MODEL", "qwen2.5-coder:7b"),
                base_url=os.getenv("OLLAMA_BASE_URL", "http://localhost:11434"),
                temperature=temperature,
            )

        case ModelTier.REASONING:
            # Teaching: DeepSeek R1 via NVIDIA NIM — free hosted inference.
            # R1 is a "reasoning model" — it thinks step-by-step internally before
            # answering (similar to OpenAI o1). This makes it much better than
            # standard models at: math proofs, logic puzzles, multi-step planning,
            # complex debugging, and anything requiring careful sequential reasoning.
            #
            # Why NIM instead of the official DeepSeek API?
            #   - NIM hosts it on NVIDIA US infrastructure (not Chinese servers)
            #   - Free tier: ~40 RPM — plenty for agent use
            #   - OpenAI-compatible API (just swap base_url)
            #
            # Use for: multi-step math, complex planning chains, logical deduction,
            # anything where you want the model to "show its work" before answering.
            nvidia_key = os.getenv("NVIDIA_API_KEY", "")
            if not (nvidia_key and nvidia_key.startswith("nvapi-")):
                raise ValueError(
                    "REASONING tier requires NVIDIA_API_KEY.\n"
                    "Get your free key at: build.nvidia.com → Get API Key\n"
                    "Key starts with 'nvapi-'. Add NVIDIA_API_KEY=nvapi-... to .env"
                )
            from langchain_openai import ChatOpenAI
            return ChatOpenAI(
                model=os.getenv("DEFAULT_REASONING_MODEL", "deepseek-ai/deepseek-r1"),
                api_key=nvidia_key,
                base_url="https://integrate.api.nvidia.com/v1",
                temperature=temperature,
                max_tokens=8192,
            )

        case _:
            raise ValueError(
                f"Unknown model tier: {tier}. "
                f"Valid tiers: {[t.value for t in ModelTier]}"
            )


# ── Retry wrapper ─────────────────────────────────────────────────────────────

def get_llm_with_retry(
    tier: ModelTier = ModelTier.STANDARD,
    temperature: float = 0.0,
    model_override: Optional[str] = None,
) -> BaseChatModel:
    """Return an LLM with automatic retry on transient failures.

    Uses langchain-core's built-in `.with_retry()` which wraps the LLM's
    invoke/ainvoke methods with tenacity-based retry logic.

    Retries up to 3 times with exponential backoff (1s, 2s, 4s) on
    rate limits, network errors, and server errors.
    """
    llm = get_llm(tier, temperature, model_override)
    return llm.with_retry(
        stop_after_attempt=3,
        wait_exponential_jitter=True,
    )


# ── Model name override ───────────────────────────────────────────────────────

def _build_model_by_name(model_name: str, temperature: float) -> BaseChatModel:
    """
    Build any specific model by name. Used for one-off overrides.

    Teaching: This is an "escape hatch" — when the tier system is too coarse
    and you need a specific model version (e.g. 'claude-opus-4-5' for a
    particularly demanding task, or 'gemini-1.5-pro' for a legacy reason).
    """
    if model_name.startswith("claude"):
        from langchain_anthropic import ChatAnthropic
        return ChatAnthropic(
            model=model_name,
            api_key=os.getenv("ANTHROPIC_API_KEY"),
            temperature=temperature,
        )
    elif model_name.startswith("gpt") or model_name.startswith("o1") or model_name.startswith("o3"):
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(
            model=model_name,
            api_key=os.getenv("OPENAI_API_KEY"),
            temperature=temperature,
        )
    elif model_name.startswith("gemini"):
        from langchain_google_genai import ChatGoogleGenerativeAI
        return ChatGoogleGenerativeAI(
            model=model_name,
            google_api_key=os.getenv("GOOGLE_API_KEY"),
            temperature=temperature,
        )
    elif "/" in model_name:
        # NIM models use org/model format (e.g. "deepseek-ai/deepseek-r1")
        from langchain_openai import ChatOpenAI
        return ChatOpenAI(
            model=model_name,
            api_key=os.getenv("NVIDIA_API_KEY"),
            base_url="https://integrate.api.nvidia.com/v1",
            temperature=temperature,
        )
    else:
        # Assume Ollama for anything else (local models)
        from langchain_ollama import ChatOllama
        return ChatOllama(
            model=model_name,
            base_url=os.getenv("OLLAMA_BASE_URL", "http://localhost:11434"),
            temperature=temperature,
        )


# ── Smoke Test ────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    """
    Run this to verify your full LLM stack is working.

    Command:
        PYTHONPATH=. uv run python agents/shared/llm.py
    """
    from rich.console import Console
    from rich.panel import Panel
    from rich.table import Table
    from rich.text import Text

    console = Console()

    console.print(Panel.fit(
        "[bold cyan]Agent OS — LLM Stack Smoke Test[/bold cyan]\n"
        "[dim]Testing all 7 model tiers[/dim]",
        border_style="cyan"
    ))

    test_prompt = "Reply with exactly: 'Agent OS online.' Nothing else."

    results = []
    tests = [
        (ModelTier.LOCAL,    "LOCAL     (Ollama llama3.2)",        "free, private"),
        (ModelTier.FAST,     "FAST      (Gemini Flash or Haiku)",  "near-free, fast"),
        (ModelTier.STANDARD, "STANDARD  (Claude Sonnet)",          "primary reasoning"),
        (ModelTier.VISION,   "VISION    (GPT-4o)",                 "multimodal"),
        (ModelTier.CODE,     "CODE      (deepseek-coder-v2)",      "code specialized"),
    ]

    for i, (tier, name, note) in enumerate(tests, 1):
        label = Text()
        label.append(f"\n{i}/{len(tests)} ", style="yellow")
        label.append(name, style="bold")
        label.append(f"  [{note}]", style="dim")
        console.print(label)

        try:
            llm = get_llm(tier)
            response = llm.invoke(test_prompt)
            console.print(f"  [green]✓[/green] {response.content}")
            results.append((name, "✓", "green"))
        except Exception as e:
            short_err = str(e)[:80]
            console.print(f"  [red]✗[/red] {short_err}")
            results.append((name, "✗", "red"))

    total = len(tests) + 2  # + DEEP + REASONING

    # Test DEEP tier only if GOOGLE_API_KEY is set
    console.print(f"\n{len(tests) + 1}/{total} DEEP      (Gemini Pro)  [2M context window]")
    if os.getenv("GOOGLE_API_KEY"):
        try:
            llm = get_llm(ModelTier.DEEP)
            response = llm.invoke(test_prompt)
            console.print(f"  [green]✓[/green] {response.content}")
            results.append(("DEEP (Gemini Pro)", "✓", "green"))
        except Exception as e:
            console.print(f"  [red]✗[/red] {str(e)[:80]}")
            results.append(("DEEP (Gemini Pro)", "✗", "red"))
    else:
        console.print("  [dim yellow]Skipped — add GOOGLE_API_KEY to .env[/dim yellow]")
        console.print("  [dim]Get free key at: https://aistudio.google.com[/dim]")
        results.append(("DEEP (Gemini Pro)", "—", "yellow"))

    # Test REASONING tier only if NVIDIA_API_KEY is set
    console.print(f"\n{total}/{total} REASONING (DeepSeek R1 via NIM)  [free, chain-of-thought]")
    if os.getenv("NVIDIA_API_KEY"):
        try:
            llm = get_llm(ModelTier.REASONING)
            response = llm.invoke(test_prompt)
            console.print(f"  [green]✓[/green] {response.content}")
            results.append(("REASONING (DeepSeek R1)", "✓", "green"))
        except Exception as e:
            console.print(f"  [red]✗[/red] {str(e)[:80]}")
            results.append(("REASONING (DeepSeek R1)", "✗", "red"))
    else:
        console.print("  [dim yellow]Skipped — add NVIDIA_API_KEY to .env[/dim yellow]")
        console.print("  [dim]Get free key at: build.nvidia.com[/dim]")
        results.append(("REASONING (DeepSeek R1)", "—", "yellow"))

    # Summary table
    console.print()
    table = Table(title="Results", border_style="dim")
    table.add_column("Model", style="bold")
    table.add_column("Status")
    for name, status, color in results:
        table.add_row(name, f"[{color}]{status}[/{color}]")
    console.print(table)

    console.print("\n[dim]LangSmith traces → https://smith.langchain.com[/dim]")
    console.print("[dim]Project: agent-os[/dim]")
