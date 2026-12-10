"""
Project adapter + helper unit tests — exercise the InterviewConfig bridge
and slugification without needing a database.
"""

from __future__ import annotations

import pytest
import uuid


def _fake_project(**overrides):
    from agents.saas import models

    defaults = dict(
        id=uuid.uuid4(),
        org_id=uuid.uuid4(),
        name="Onboarding Q2",
        slug="onboarding-q2",
        intro_message="Hi, I'm {agent_name}, let's chat.",
        audience_context="Sales reps using our CRM.",
        research_goals="Find friction in current dashboard.",
        participant_roles_json=["Sales Rep", "Sales Manager"],
        insight_categories_json=["Friction"],
        agent_display_name="Friday",
        agent_purpose="learning about your workflow",
        language_default="en",
        session_duration_minutes=12,
        questions_per_session=10,
        synthesis_framework="RICE",
    )
    defaults.update(overrides)
    return models.Project(**defaults)


def test_slugify_produces_lowercase_dashed():
    from agents.saas.projects import slugify

    assert slugify("Onboarding Flow Q2!") == "onboarding-flow-q2"
    assert slugify("    --- garbage --- ") == "garbage"
    assert slugify("") == "project"


def test_build_context_for_llm_includes_all_sections():
    from agents.saas.projects import build_context_for_llm

    project = _fake_project()
    ctx = build_context_for_llm(project)
    assert "PROJECT: Onboarding Q2" in ctx
    assert "PURPOSE: learning about your workflow" in ctx
    assert "AUDIENCE:" in ctx
    assert "Sales reps using our CRM." in ctx
    assert "RESEARCH GOALS" in ctx
    assert "Find friction in current dashboard." in ctx
    assert "Sales Rep" in ctx
    assert "Friction" in ctx
    assert "senior UX researcher" in ctx


def test_to_interview_config_maps_all_critical_fields():
    from agents.saas.projects import to_interview_config

    project = _fake_project()
    cfg = to_interview_config(project)
    assert cfg.name == "project-onboarding-q2"
    assert cfg.agent_display_name == "Friday"
    assert cfg.participant_types == ["Sales Rep", "Sales Manager"]
    assert cfg.session_duration_minutes == 12
    assert cfg.questions_per_session == 10
    assert cfg.synthesis_framework == "RICE"
    assert cfg.report_format == "saas"
    assert "{agent_name}" in cfg.opening_message_template
    assert cfg.context_for_llm  # non-empty


def test_project_input_rejects_blank_name():
    from agents.saas.projects import ProjectInput

    pi = ProjectInput(name="")
    with pytest.raises(ValueError):
        pi.validate()


def test_project_input_rejects_bad_framework():
    from agents.saas.projects import ProjectInput

    pi = ProjectInput(name="Test", synthesis_framework="BOGUS")
    with pytest.raises(ValueError):
        pi.validate()


def test_project_input_accepts_known_frameworks():
    from agents.saas.projects import ProjectInput

    for fw in ("RICE", "MOSCOW", "KANO", "ICE"):
        pi = ProjectInput(name="Test", synthesis_framework=fw)
        pi.validate()  # should not raise
