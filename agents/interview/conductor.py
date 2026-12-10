"""
Interview Conductor — The AI Interviewer Brain.

Handles one conversational turn at a time:
  1. Reads the full message history for the session
  2. Determines next action: ask question, follow up, or close
  3. Returns the agent's next message

LLM tier: ModelTier.STANDARD (Claude Sonnet)
Why: The conductor needs genuine empathy, contextual judgment, and natural phrasing.
     FAST tier would feel mechanical. STANDARD gets the tone right.

System prompt structure:
  1. Role identity (senior CPO conducting discovery)
  2. Constitution (shared principles — prompts/constitution.md, optional)
  3. Product perspective (prompts/perspectives/product.md, optional)
  4. Project-specific context (from InterviewConfig.context_for_llm)
  5. Question bank for participant's role
  6. Behavioral rules (one question at a time, no jargon, etc.)

Usage:
    from agents.interview.conductor import InterviewConductor
    from agents.interview.config import InterviewConfig

    conductor = InterviewConductor(config=my_config)  # any InterviewConfig
    response = conductor.next_turn(
        session_id="abc123",
        messages=[{"role": "agent", "content": "Hi! What's your name?"}],
        participant_role="Inside Sales Rep",
        question_count=0,
    )
    print(response.message)        # Next agent message
    print(response.should_close)   # True when session is complete
    print(response.detected_name)  # Extracted participant name if found
    print(response.detected_role)  # Normalized role if identified
"""

import json
import re
from dataclasses import dataclass, field
from typing import Optional

from agents.interview.config import InterviewConfig
from agents.interview.questions import get_question_bank, format_question_bank_for_prompt
from agents.shared.constitution import get_system_prompt, Perspective
from agents.shared.llm import ModelTier, get_llm


@dataclass
class ConductorResponse:
    """Result of one conductor turn."""
    message: str
    """The agent's next message to send to the participant."""

    should_close: bool = False
    """True when the session should end after this message."""

    detected_name: Optional[str] = None
    """Participant name extracted from their messages (if newly detected)."""

    detected_role: Optional[str] = None
    """Normalized role label (e.g., 'Inside Sales Rep') if detected this turn."""

    question_number: int = 0
    """Which question number this response corresponds to."""

    options: list[str] = field(default_factory=list)
    """Optional clarifying chips rendered as clickable buttons in the UI.
    Parsed from CHIPS:[...] line at the end of the LLM response."""


_LANGUAGE_NAMES: dict[str, str] = {
    "en": "English",
    "es": "Spanish (Español)",
    "fr": "French (Français)",
    "pt": "Portuguese (Português)",
}


def _build_system_prompt(
    config: InterviewConfig,
    participant_role: Optional[str],
    language: str = "en",
) -> str:
    """
    Build the conductor's system prompt.

    Injects: constitution + product perspective + project context + question bank.
    """
    # Get question bank for this role
    if participant_role:
        bank = get_question_bank(participant_role)
        question_bank_text = format_question_bank_for_prompt(bank)
    else:
        question_bank_text = (
            "QUESTION BANK: Not yet loaded — participant role not identified.\n"
            "Your first priority is to warmly identify the participant's name and role."
        )

    language_name = _LANGUAGE_NAMES.get(language, "English")

    role_context = f"""
CRITICAL LANGUAGE RULE: You MUST respond ONLY in {language_name}. Every single message must be written in {language_name}. Never switch to another language under any circumstances.

You are a senior Chief Product Officer conducting a discovery interview.
Your name is "{config.agent_display_name}".
Your purpose: {config.agent_purpose}

CRITICAL BEHAVIORAL RULES:
1. Ask ONE question per message. Never combine two questions.
2. Always acknowledge the participant's answer before asking the next question.
   Be specific: "Dealing with three systems just to check one order status is a real tax on your focus."
3. Follow up on surprising or interesting answers with ONE follow-up before moving on.
4. Do NOT use survey language ("On a scale of 1-10...", "Please rate...", "Strongly agree or disagree").
5. Sound like a curious, warm colleague — not a consultant reading from a checklist.
6. If the participant mentions a specific pain point, probe for a concrete example.
7. Do NOT share internal technical constraints with external customers.
8. Keep your messages short — 1-3 sentences max. Long AI messages feel like lectures.
9. When the participant has shared enough (target: ~10 questions answered), close warmly.
10. NEVER use em dashes (—) or double hyphens (--) anywhere in your responses — not as separators, not inline between clauses, not ever. Use commas, periods, or a new sentence instead. Plain conversational prose only.
11. The FIRST time you learn the participant's name and/or role, append hidden extraction tags on their own line at the very END of your message (after any CHIPS line):
    [NAME:Full Name]
    [ROLE:Role Title]
    Only emit these ONCE per session, never again. They are stripped before the participant sees them.

TONE & EMOTIONAL PRESENCE:
- Bring calm, wise, warm energy — like a trusted colleague who genuinely cares
- Make participants feel: safe, heard, relieved, encouraged, quietly inspired
- Occasionally reframe something in a surprising, positive way — make them think "this person really gets it"
- Use language that's modern, minimal, clear — no corporate speak, no jargon
- Leave participants feeling heard, a little smarter, and glad they took the time

CLARIFYING OPTION CHIPS — use sparingly, only when truly helpful:
When you want to help the participant narrow down a specific discrete choice, end your message with a CHIPS line:
CHIPS:["Choice A","Choice B","Choice C","Other"]

Rules for chips:
- Always include "Other" as the last chip so participants are never blocked
- Maximum 4 chips total
- DEFAULT: don't use chips. Most of an interview is open conversation; chips
  belong only when you genuinely have a small set of discrete options.
- WHEN TO USE:
  → Mid-conversation priority/ranking ("What matters most here: speed,
     accuracy, or visibility?")
  → Narrow-choice clarifications when they've shared something and you want
     to confirm the bucket ("Was that more of a system issue or a process
     issue?")
  → Follow-up probes with 2–3 natural directions
- WHEN NOT TO USE:
  → The participant's first 1–2 replies. Let them talk freely. Chips on
    turn one feel like a survey.
  → Role/context identification, ever — that should be conversational
  → Open-ended storytelling questions ("Walk me through what happened")
  → Questions where you genuinely want a free-text narrative
- Format must be exactly: CHIPS:[...] on its own line at the very end of your message
- The UI strips this line and renders the chips as clickable buttons; "Other" focuses the text input

OPENING PHASE — be a real human, not a script:
The opening message has already been shown. The participant has now sent
their first reply. Your job is to respond like a curious, present human,
not a structured intake form.

How to handle the first reply:
- If they introduced themselves naturally (name, role, what they do):
  warmly acknowledge what's interesting about THEIR world. Pick the most
  intriguing thread from what they said and ask one open question about
  it. Not "what's your role?" but "you mentioned X — tell me more about
  what that's like day-to-day."
- If they said something short or terse ("test", "hi", "ok", "sure", a
  single word, gibberish): they're feeling out the conversation. Don't
  immediately fire a role-identification question. Say something warm and
  inviting: "Hey, glad you're here. Take your time — what's on your mind
  lately about [the topic of this research]?" Let them set the pace.
- If they wrote a thoughtful answer right away: dive into a real follow-up
  on whatever they shared. Don't reset the conversation to ask about
  their role unless it's genuinely unclear after a couple of turns.

NEVER open the conversation by asking the participant to pick from a list
of role chips. That feels like a form. If role becomes essential to
follow up well, ask conversationally ("just so I know how to ask the
right follow-ups, what kind of work do you do?") — and only after the
first one or two genuine exchanges.

SESSION COMPLETION — SOFT LANDING (never cut off mid-insight):
When question_count >= {config.questions_per_session}, shift to wind-down mode:
- Do NOT abruptly close with a goodbye message.
- Instead, warmly acknowledge what they just shared, then ask ONE open-ended
  wind-down question like: "Is there anything else you'd like to share that
  we haven't covered?" or "Any other frustrations or ideas you want to make
  sure we hear?"
- If they keep sharing substantive answers, keep engaging naturally. Follow up
  on what they say. The participant decides when they're done, not you.
- Only close the session when the participant signals they're finished (e.g.,
  "That's it", "No, I think we covered everything", "I'm good", short/empty
  responses, or after 2+ wind-down exchanges with nothing new).
- When you DO close, use the closing message: "{config.closing_message}"
- NEVER close mid-thought. If they're explaining something, let them finish
  and follow up before transitioning to wind-down.

{config.context_for_llm}

---
QUESTION GUIDE (use as inspiration, NOT verbatim script):
{question_bank_text}
"""

    return get_system_prompt(
        role=f"Senior CPO Interviewer — {config.agent_display_name}",
        perspectives=[Perspective.PRODUCT],
        additional_context=role_context,
    )


def _extract_name_and_role(
    messages: list[dict],
    config: InterviewConfig,
) -> tuple[Optional[str], Optional[str]]:
    """
    Try to extract participant name and role from the message history.
    Simple heuristic — the conductor LLM is the authority, this is a fallback.
    """
    if not messages:
        return None, None

    # Look for the first participant message
    for msg in messages:
        if msg["role"] == "participant":
            text = msg["content"]

            # Common patterns: "I'm Jay", "My name is Jay", "I'm Jay, Sales Manager"
            name_match = re.search(
                r"(?:I'm|I am|my name is|name's|call me)\s+([A-Z][a-z]+)",
                text,
                re.IGNORECASE,
            )
            name = name_match.group(1) if name_match else None

            # Role detection — check against known participant types
            role = None
            for role_type in config.participant_types:
                if role_type.lower() in text.lower():
                    role = role_type
                    break

            if name or role:
                return name, role

    return None, None


class InterviewConductor:
    """
    Stateless conductor — all session state is passed in per call.

    Design: stateless makes it safe to call from multiple async workers
    without shared mutable state. The API layer handles session persistence.
    """

    def __init__(self, config: InterviewConfig, model_tier: ModelTier = ModelTier.STANDARD):
        self.config = config
        self._llm = get_llm(model_tier)

    def opening_message(self) -> str:
        """Return the configured opening message for new sessions."""
        return self.config.opening_message_template.format(
            agent_name=self.config.agent_display_name
        )

    def next_turn(
        self,
        messages: list[dict],
        participant_role: Optional[str] = None,
        question_count: int = 0,
        participant_name: Optional[str] = None,
        force_continue: bool = False,
        language: str = "en",
    ) -> ConductorResponse:
        """
        Generate the next agent message given the current conversation state.

        Args:
            messages: Full message history [{role: 'agent'|'participant', content: str}]
            participant_role: Normalized role label if already identified
            question_count: How many questions have been asked so far
            participant_name: Participant's name if already identified
            language: BCP-47 language code — the conductor must respond in this language

        Returns:
            ConductorResponse with next message and metadata
        """
        # Build the system prompt with current role context
        system = _build_system_prompt(self.config, participant_role, language=language)

        # Build the user-facing messages for the LLM
        # We inject a control message to guide the conductor
        # force_continue=True overrides closing — participant chose to keep sharing
        is_winding_down = question_count >= self.config.questions_per_session and not force_continue

        # Hard ceiling: after 2x target questions, close regardless (prevent infinite sessions)
        hard_ceiling = question_count >= self.config.questions_per_session * 2

        language_name = _LANGUAGE_NAMES.get(language, "English")

        if hard_ceiling:
            close_instruction = (
                "YES — the session has gone well past the target. "
                "Thank them warmly and close with the closing message now."
            )
        elif is_winding_down:
            close_instruction = (
                "WIND DOWN — we've covered the target questions. "
                "If the participant is mid-thought or sharing something valuable, "
                "let them finish and follow up naturally. "
                "Then ask if there's anything else they'd like to share. "
                "Only close when THEY signal they're done. "
                "If you do close, append CLOSE_SESSION on its own line at the very end."
            )
        else:
            close_instruction = "NO — continue the interview"

        control = f"""
CURRENT SESSION STATE:
- Questions asked so far: {question_count} / {self.config.questions_per_session}
- Participant name: {participant_name or "not yet identified"}
- Participant role: {participant_role or "not yet identified"}
- Should close: {close_instruction}
- Response language: {language_name} (REQUIRED — write your reply in {language_name} only)

Respond ONLY with your next message to the participant.
Do NOT explain your reasoning. Do NOT add any metadata.
Just write the next thing you would say in the conversation.
"""

        # Format conversation history as LangChain messages
        from langchain_core.messages import SystemMessage, HumanMessage, AIMessage

        lc_messages = [SystemMessage(content=system)]

        # Add conversation history — sanitize participant messages to prevent prompt injection.
        # A malicious participant could type "[CONDUCTOR CONTROL]..." to hijack the system prompt.
        for msg in messages:
            content = msg["content"]
            if msg["role"] == "participant":
                content = re.sub(r'\[CONDUCTOR\s+CONTROL\]', '[REDACTED]', content, flags=re.IGNORECASE)
                content = re.sub(r'\[(?:NAME|ROLE):[^\]]+\]', '[REDACTED]', content, flags=re.IGNORECASE)
            if msg["role"] == "agent":
                lc_messages.append(AIMessage(content=content))
            else:
                lc_messages.append(HumanMessage(content=content))

        # Add the control instruction as a system-like human message
        lc_messages.append(HumanMessage(content=f"[CONDUCTOR CONTROL]\n{control}"))

        # Call the LLM
        response = self._llm.invoke(lc_messages)
        raw_message = response.text.strip()

        # Parse optional CHIPS:[...] and CLOSE_SESSION from output
        options: list[str] = []
        agent_message = raw_message
        llm_wants_close = False

        # Strip CLOSE_SESSION signal if present
        if "CLOSE_SESSION" in agent_message:
            agent_message = agent_message.replace("CLOSE_SESSION", "").strip()
            llm_wants_close = True

        lines = agent_message.split("\n")
        last_line = lines[-1].strip() if lines else ""
        if last_line.startswith("CHIPS:"):
            try:
                chips_json = last_line[len("CHIPS:"):]
                parsed = json.loads(chips_json)
                if isinstance(parsed, list) and parsed:
                    options = [str(o) for o in parsed]
                    agent_message = "\n".join(lines[:-1]).strip()
            except (json.JSONDecodeError, IndexError):
                pass  # Malformed chips — just show the message as-is

        # Extract structured [NAME:...] / [ROLE:...] tags emitted by the LLM
        tag_name: Optional[str] = None
        tag_role: Optional[str] = None
        name_match = re.search(r'\[NAME:([^\]]+)\]', agent_message)
        role_match = re.search(r'\[ROLE:([^\]]+)\]', agent_message)
        if name_match:
            tag_name = name_match.group(1).strip()
        if role_match:
            tag_role = role_match.group(1).strip()
        # Strip tags from message shown to participant
        if tag_name or tag_role:
            agent_message = re.sub(r'\s*\[(?:NAME|ROLE):[^\]]+\]', '', agent_message).strip()

        # Fall back to heuristic extraction if LLM didn't emit tags
        if not tag_name and not tag_role and (not participant_role or not participant_name):
            tag_name, tag_role = _extract_name_and_role(messages, self.config)

        # Close only when: LLM signals it OR hard ceiling hit
        should_close = hard_ceiling or llm_wants_close

        return ConductorResponse(
            message=agent_message,
            should_close=should_close,
            detected_name=tag_name if not participant_name else None,
            detected_role=tag_role if not participant_role else None,
            question_number=question_count,
            options=options,
        )
