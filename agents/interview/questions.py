"""
Role-based question banks for research interviews.

The conductor never reads these verbatim. They are injected into the system
prompt as a *guide*: the LLM picks, adapts and follows up based on what the
participant actually says. Each bank follows the same discovery arc:

    warmup → pain points → feature appetite → priority → close

Add a bank per participant type you interview often. Unknown roles fall back
to GENERAL, which is written to work for any product or service.
"""

from dataclasses import dataclass


@dataclass
class QuestionSet:
    """One role's discovery guide, grouped by interview phase."""

    role: str
    warmup: list[str]
    pain_points: list[str]
    feature_need: list[str]
    priority: list[str]
    close: list[str]


GENERAL = QuestionSet(
    role="Participant",
    warmup=[
        "To set the scene, how does this product fit into your week?",
        "When did you last use it, and what were you trying to get done?",
    ],
    pain_points=[
        "Walk me through the last time it didn't work the way you expected. What happened?",
        "What's the most frustrating part of the experience today?",
        "Where do you find yourself working around it, or using something else instead?",
        "What takes longer than it should?",
    ],
    feature_need=[
        "If you could wave a magic wand and change one thing, what would it be?",
        "What would you expect it to do that it doesn't today?",
        "Is there a tool you use elsewhere that handles this better? What makes it better?",
    ],
    priority=[
        "Of everything we've talked about, what matters most to you, and why?",
        "What would make you recommend it to a friend or colleague?",
    ],
    close=[
        "Is there anything I haven't asked about that you think is important?",
    ],
)

END_CUSTOMER = QuestionSet(
    role="Customer",
    warmup=[
        "How did you first come across the product, and what made you try it?",
        "What were you hoping it would do for you?",
    ],
    pain_points=[
        "Tell me about a moment it let you down. What were you doing at the time?",
        "Was there ever a point you thought about stopping? What was going on?",
        "How does the price feel relative to what you get?",
    ],
    feature_need=[
        "What would make it a must-have rather than a nice-to-have?",
        "What did you try before this, and what was missing there?",
    ],
    priority=[
        "If only one problem could be fixed this year, which should it be?",
    ],
    close=[
        "What would bring you back, or keep you around for another year?",
    ],
)

INTERNAL_STAKEHOLDER = QuestionSet(
    role="Internal stakeholder",
    warmup=[
        "What does your team own, and how does this product touch your work?",
    ],
    pain_points=[
        "Where do customer problems land on your desk? Walk me through a recent one.",
        "Which questions from customers are hardest for you to answer today?",
        "Where does information get lost between teams?",
    ],
    feature_need=[
        "What would make your team noticeably faster or more confident?",
        "What data do you wish you had that you don't today?",
    ],
    priority=[
        "What's the single biggest risk if nothing changes in the next year?",
    ],
    close=[
        "What should a product team understand about your world before designing anything?",
    ],
)

QUESTION_BANKS: dict[str, QuestionSet] = {
    "Customer": END_CUSTOMER,
    "Cancelled customer": END_CUSTOMER,
    "User": END_CUSTOMER,
    "Internal stakeholder": INTERNAL_STAKEHOLDER,
    "Employee": INTERNAL_STAKEHOLDER,
}


def get_question_bank(participant_role: str) -> QuestionSet:
    """Return the bank for a role: exact match, then fuzzy match, then GENERAL."""
    if participant_role in QUESTION_BANKS:
        return QUESTION_BANKS[participant_role]

    role_lower = participant_role.lower()
    for key, bank in QUESTION_BANKS.items():
        if key.lower() in role_lower or role_lower in key.lower():
            return bank

    return GENERAL


def format_question_bank_for_prompt(bank: QuestionSet) -> str:
    """Format a bank as a prompt section. The conductor treats it as a guide."""
    sections = [
        f"PARTICIPANT ROLE: {bank.role}",
        "",
        "WARMUP QUESTIONS (use 1):",
        *[f"  - {q}" for q in bank.warmup],
        "",
        "PAIN POINT QUESTIONS (explore 3-4):",
        *[f"  - {q}" for q in bank.pain_points],
        "",
        "FEATURE APPETITE QUESTIONS (explore 3-4):",
        *[f"  - {q}" for q in bank.feature_need],
        "",
        "PRIORITY QUESTIONS (use 1-2):",
        *[f"  - {q}" for q in bank.priority],
        "",
        "CLOSING (use 1):",
        *[f"  - {q}" for q in bank.close],
    ]
    return "\n".join(sections)
