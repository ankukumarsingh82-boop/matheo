"""Tests for publish-time figure captioning."""

import asyncio

import app.diagram_describe as mod
from app.diagram_describe import (
    DiagramDescribeResult,
    build_describe_prompt,
    describe_diagram_image,
)

OLYMPIC_QUESTION = (
    "Given below is the picture of the Olympic rings made by taking five congruent "
    "circles of radius 1cm each... Total area of all the dotted regions is"
)


def test_prompt_without_question_stays_generic():
    prompt = build_describe_prompt(None)
    assert "Describe this maths question-paper figure" in prompt
    assert "Question this figure belongs to" not in prompt


def test_prompt_includes_question_and_counting_discipline():
    prompt = build_describe_prompt(OLYMPIC_QUESTION)
    assert "Total area of all the dotted regions" in prompt
    assert "count them one at a time" in prompt
    # Placeholders must be fully rendered before the call.
    assert "{question_text}" not in prompt
    assert "{{" not in prompt


def test_describe_uses_the_question_grounded_prompt(monkeypatch):
    seen: dict[str, object] = {}

    async def fake_structured(prompt, schema, images=None, deployment=None, api_version=None):
        seen["prompt"] = prompt
        seen["deployment"] = deployment
        seen["images"] = images
        return DiagramDescribeResult(diagramText="Four dotted regions.", confidence=0.8)

    monkeypatch.setattr(mod, "structured", fake_structured)
    result = asyncio.run(
        describe_diagram_image(
            "image/png",
            "AAAA",
            label="Q7",
            question_text=OLYMPIC_QUESTION,
        )
    )

    assert result.status == "ready"
    assert result.diagramText == "Four dotted regions."
    assert "Total area of all the dotted regions" in seen["prompt"]
    assert seen["images"] == [{"mimeType": "image/png", "dataBase64": "AAAA"}]


def test_describe_falls_back_to_chat_deployment(monkeypatch):
    """A vision deployment that cannot serve chat must not cost us the caption."""
    tried: list[str | None] = []

    async def fake_structured(prompt, schema, images=None, deployment=None, api_version=None):
        tried.append(deployment)
        if deployment is not None:
            raise RuntimeError("deployment does not support chat completions")
        return DiagramDescribeResult(diagramText="A triangle ABC.", confidence=0.5)

    monkeypatch.setattr(mod, "structured", fake_structured)
    monkeypatch.setattr(mod, "diagram_describe_deployment", lambda: ("vision-only", "preview"))
    result = asyncio.run(
        describe_diagram_image("image/png", "AAAA", max_retries=0, question_text="Find x.")
    )

    assert result.status == "ready"
    assert tried == ["vision-only", None]


def test_describe_reports_failure_when_every_route_fails(monkeypatch):
    async def fake_structured(prompt, schema, images=None, deployment=None, api_version=None):
        raise RuntimeError("boom")

    monkeypatch.setattr(mod, "structured", fake_structured)
    result = asyncio.run(describe_diagram_image("image/png", "AAAA", max_retries=0))
    assert result.status == "failed"
    assert result.diagramText == ""
