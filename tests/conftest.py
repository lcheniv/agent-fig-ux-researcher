"""Shared pytest fixtures for Agent-Fig tests."""

import os

import pytest


@pytest.fixture(autouse=True)
def mock_env(monkeypatch):
    """Ensure tests don't rely on real .env values."""
    monkeypatch.setenv("AGENT_API_KEY", "test-key-12345")
    monkeypatch.setenv("COMPOSIO_API_KEY", "test-composio-key")
    monkeypatch.setenv("USER_ID", "test-user")
    monkeypatch.setenv("USER_EMAIL", "test@example.com")
