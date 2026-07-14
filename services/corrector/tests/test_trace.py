"""Unit tests for CORRECTOR_TRACE_DIR dump helpers (no live LLM)."""

from __future__ import annotations

import json
from pathlib import Path

from app.trace import (
    get_trace_dir,
    reset_trace_counter_for_tests,
    trace_label,
    write_trace,
)


def test_write_trace_off_when_env_unset(tmp_path, monkeypatch):
    monkeypatch.delenv("CORRECTOR_TRACE_DIR", raising=False)
    assert get_trace_dir() is None
    assert write_trace("AiMarkingResult", prompt="x", response={"a": 1}) is None
    assert list(tmp_path.iterdir()) == []


def test_write_trace_writes_prompt_and_response(tmp_path, monkeypatch):
    monkeypatch.setenv("CORRECTOR_TRACE_DIR", str(tmp_path))
    reset_trace_counter_for_tests()

    with trace_label("mark_q1"):
        stem = write_trace(
            "AiMarkingResult",
            prompt="Award marks carefully.",
            response={"awardedMarks": 2},
        )

    assert stem is not None
    prompt_path = Path(str(stem) + "_prompt.txt")
    response_path = Path(str(stem) + "_response.json")
    assert prompt_path.is_file()
    assert response_path.is_file()
    assert "Award marks carefully." in prompt_path.read_text(encoding="utf-8")
    assert json.loads(response_path.read_text(encoding="utf-8"))["awardedMarks"] == 2
    assert "mark_q1" in prompt_path.name
    assert "AiMarkingResult" in prompt_path.name
    assert prompt_path.name.startswith("001_")


def test_write_trace_increments_sequence(tmp_path, monkeypatch):
    monkeypatch.setenv("CORRECTOR_TRACE_DIR", str(tmp_path))
    reset_trace_counter_for_tests()

    first = write_trace("ocr", prompt="p1", response={"text": "a"})
    second = write_trace("extract", prompt="p2", response={"items": []})
    assert first is not None and second is not None
    assert first.name.startswith("001_")
    assert second.name.startswith("002_")


def test_inspect_script_help_mentions_setup():
    """Smoke: inspect script is importable and documents expected layout in README."""
    script = Path(__file__).resolve().parents[1] / "scripts" / "inspect_one_student.py"
    readme = Path(__file__).resolve().parents[1] / "scripts" / "README-inspect.md"
    assert script.is_file()
    text = readme.read_text(encoding="utf-8")
    for needle in (
        "01-ocr.txt",
        "02-slices.json",
        "03-extract-items.json",
        "04-mapped.json",
        "05-item-results",
        "llm/",
        "CORRECTOR_TRACE_DIR",
    ):
        assert needle in text, f"missing {needle} in README-inspect.md"
