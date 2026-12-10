"""
Unified logging factory — structured JSON logs + per-request tracing.

Usage:
    from agents.shared.log import get_logger, set_request_id, extract_token_usage
    logger = get_logger("slack")
    logger.info("Message sent", extra={"channel": "#general"})
"""

import json
import logging
import sys
import threading
import time

# ── Per-request context via thread-local storage ─────────────────────────────

_thread_local = threading.local()


def set_request_id(request_id: str) -> None:
    """Set the request ID for the current thread."""
    _thread_local.request_id = request_id


def get_request_id() -> str:
    """Get the request ID for the current thread, or empty string."""
    return getattr(_thread_local, "request_id", "")


# ── Structured JSON Formatter ────────────────────────────────────────────────

class StructuredFormatter(logging.Formatter):
    """Emit log records as JSON lines for machine parsing."""

    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        # Attach request ID if available
        req_id = get_request_id()
        if req_id:
            entry["request_id"] = req_id
        # Merge any extra fields passed via logger.info(..., extra={...})
        for key in ("elapsed_ms", "agent", "model", "tokens", "node"):
            val = getattr(record, key, None)
            if val is not None:
                entry[key] = val
        if record.exc_info and record.exc_info[0]:
            entry["exception"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


# ── Logger Factory ───────────────────────────────────────────────────────────

def get_logger(name: str) -> logging.Logger:
    """Get or create a named logger with structured JSON output."""
    logger = logging.getLogger(f"agentfig.{name}")
    if not logger.handlers:
        handler = logging.StreamHandler(sys.stderr)
        handler.setFormatter(StructuredFormatter())
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
    return logger


# ── Token Usage Extraction ───────────────────────────────────────────────────

def extract_token_usage(response) -> dict | None:
    """Extract token counts from any LangChain LLM response.

    Checks usage_metadata (Anthropic/OpenAI) and response_metadata (Google).
    Returns {"input_tokens": N, "output_tokens": N, "total_tokens": N} or None.
    """
    # LangChain standard: response.usage_metadata
    usage = getattr(response, "usage_metadata", None)
    if usage and isinstance(usage, dict):
        inp = usage.get("input_tokens", 0)
        out = usage.get("output_tokens", 0)
        return {"input_tokens": inp, "output_tokens": out, "total_tokens": inp + out}

    # Fallback: response.response_metadata.token_usage (Google GenAI)
    resp_meta = getattr(response, "response_metadata", None)
    if resp_meta and isinstance(resp_meta, dict):
        token_usage = resp_meta.get("token_usage") or resp_meta.get("usage")
        if token_usage and isinstance(token_usage, dict):
            inp = token_usage.get("prompt_tokens", token_usage.get("input_tokens", 0))
            out = token_usage.get("completion_tokens", token_usage.get("output_tokens", 0))
            return {"input_tokens": inp, "output_tokens": out, "total_tokens": inp + out}

    return None


# ── LLM Usage Logging ──────────────────────────────────────────────────────

def log_llm_usage(response, agent: str, model: str = "", run_id: str = "") -> None:
    """Log token usage from an LLM response to the cost tracking store.

    Safe to call anywhere — never raises. Extracts tokens from the response
    and writes to FeedbackStore.log_token_usage().

    Args:
        response:  LangChain LLM response (AIMessage or similar).
        agent:     Name of the calling agent (e.g. "director", "gmail").
        model:     Model name/ID. If empty, attempts to read from response metadata.
        run_id:    Optional run ID for tracing.
    """
    try:
        usage = extract_token_usage(response)
        if not usage:
            return

        if not model:
            resp_meta = getattr(response, "response_metadata", {}) or {}
            model = resp_meta.get("model_name", resp_meta.get("model", "unknown"))

        from agents.eval.feedback_store import get_feedback_store
        store = get_feedback_store()
        store.log_token_usage(
            agent=agent,
            model=str(model),
            input_tokens=usage["input_tokens"],
            output_tokens=usage["output_tokens"],
            run_id=run_id,
        )
    except Exception:
        pass  # Cost tracking never breaks the calling code


# ── Timed Node Decorator ────────────────────────────────────────────────────

def timed_node(fn=None, *, timeout: float = 0):
    """Decorator that logs elapsed_ms for LangGraph node functions.

    Usage:
        @timed_node
        def my_node(state): ...

        @timed_node(timeout=30)
        def my_node(state): ...

    When timeout > 0, the node is cancelled after that many seconds and
    returns a graceful fallback dict.
    """
    import functools

    def decorator(func):
        @functools.wraps(func)
        def wrapper(state, *args, **kwargs):
            logger = get_logger("node")
            node_name = func.__name__
            start = time.monotonic()

            if timeout > 0:
                import concurrent.futures
                with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                    future = pool.submit(func, state, *args, **kwargs)
                    try:
                        result = future.result(timeout=timeout)
                    except concurrent.futures.TimeoutError:
                        elapsed_ms = round((time.monotonic() - start) * 1000)
                        logger.warning(
                            "%s timed out after %ds",
                            node_name, timeout,
                            extra={"elapsed_ms": elapsed_ms, "node": node_name},
                        )
                        # Return graceful fallback — find the result key
                        agent = node_name.replace("specialist_", "").replace("_node", "")
                        return {f"{agent}_result": f"{agent} timed out after {timeout}s"}
            else:
                result = func(state, *args, **kwargs)

            elapsed_ms = round((time.monotonic() - start) * 1000)
            logger.info(
                "%s completed in %dms",
                node_name, elapsed_ms,
                extra={"elapsed_ms": elapsed_ms, "node": node_name},
            )
            return result

        return wrapper

    if fn is not None:
        return decorator(fn)
    return decorator
