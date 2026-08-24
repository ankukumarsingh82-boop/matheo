"""Per-call Azure deployment routing for structured() calls."""

from __future__ import annotations

import app.llm as llm
from app.llm import (
    diagram_describe_deployment,
    get_chat_llm,
    get_llm_for,
    settings,
    solver_deployment,
)


def test_default_args_reuse_the_shared_chat_client(monkeypatch):
    monkeypatch.setattr(llm, "_llm", object())
    assert get_llm_for() is get_chat_llm()
    assert get_llm_for(settings.azure_openai_deployment) is get_chat_llm()
    assert get_llm_for("") is get_chat_llm()


def test_other_deployments_get_their_own_cached_client(monkeypatch):
    built: list[tuple[str, str]] = []

    def fake_build(deployment: str, api_version: str):
        built.append((deployment, api_version))
        return object()

    monkeypatch.setattr(llm, "_build_llm", fake_build)
    monkeypatch.setattr(llm, "_llm_by_deployment", {})

    first = get_llm_for("vision-model", "preview")
    second = get_llm_for("vision-model", "preview")
    assert first is second
    assert built == [("vision-model", "preview")]

    get_llm_for("another-model", "preview")
    assert len(built) == 2


def test_describe_deployment_prefers_explicit_then_vision(monkeypatch):
    monkeypatch.setattr(settings, "diagram_describe_deployment", "big-vision")
    monkeypatch.setattr(settings, "diagram_describe_api_version", "2025-01-01")
    assert diagram_describe_deployment() == ("big-vision", "2025-01-01")

    monkeypatch.setattr(settings, "diagram_describe_deployment", "")
    monkeypatch.setattr(settings, "math_ocr_deployment", "gpt-5.4-mini")
    monkeypatch.setattr(settings, "math_ocr_azure_api_version", "preview")
    # The vision deployment travels with its own API version, not the chat one.
    assert diagram_describe_deployment() == ("gpt-5.4-mini", "preview")


def test_solver_deployment_defaults_to_gpt_54_mini_with_chat_api_version(monkeypatch):
    monkeypatch.setattr(settings, "solver_deployment", "gpt-5.4-mini")
    monkeypatch.setattr(settings, "solver_api_version", "")
    monkeypatch.setattr(settings, "azure_openai_api_version", "2024-08-01-preview")
    assert solver_deployment() == ("gpt-5.4-mini", "2024-08-01-preview")


def test_solver_deployment_uses_explicit_override(monkeypatch):
    monkeypatch.setattr(settings, "solver_deployment", "gpt-5.4")
    monkeypatch.setattr(settings, "solver_api_version", "2025-01-01-preview")
    assert solver_deployment() == ("gpt-5.4", "2025-01-01-preview")


def test_solver_deployment_empty_falls_back_to_gpt_54_mini(monkeypatch):
    monkeypatch.setattr(settings, "solver_deployment", "  ")
    monkeypatch.setattr(settings, "solver_api_version", "")
    monkeypatch.setattr(settings, "azure_openai_api_version", "2024-08-01-preview")
    assert solver_deployment() == ("gpt-5.4-mini", "2024-08-01-preview")
