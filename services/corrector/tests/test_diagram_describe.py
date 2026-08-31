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


def test_physics_describe_prompt_uses_physics_wording():
    prompt = build_describe_prompt(None, subject="physics")
    assert "Describe this physics question-paper figure" in prompt
    assert "circuit" in prompt.lower()
    assert "Describe this maths question-paper figure" not in prompt

    grounded = build_describe_prompt("Draw the circuit for Ohm's law.", subject="science")
    assert "Draw the circuit for Ohm's law." in grounded
    assert "ray diagrams" in grounded
    assert "maths question-paper figure" not in grounded


def test_prompt_includes_question_and_grounding_principles():
    prompt = build_describe_prompt(OLYMPIC_QUESTION)
    assert "Total area of all the dotted regions" in prompt
    assert "don't be a nitpick" in prompt
    assert "what the diagram is trying to express" in prompt
    assert "Systematic Visual Scan" in prompt
    assert "Strict Anti-Hallucination" in prompt
    assert "Localized Detailing" in prompt
    # Placeholders must be fully rendered before the call.
    assert "{question_text}" not in prompt
    assert "{{" not in prompt
    assert '"diagramText"' in prompt
    assert '"confidence"' in prompt


def test_describe_uses_responses_path_with_grounded_prompt(monkeypatch):
    seen: dict[str, object] = {}

    async def fake_responses(prompt, *, mime_type, data_base64, deployment, api_version):
        seen["prompt"] = prompt
        seen["deployment"] = deployment
        seen["api_version"] = api_version
        seen["mime_type"] = mime_type
        seen["data_base64"] = data_base64
        return DiagramDescribeResult(diagramText="Four dotted regions.", confidence=0.8)

    monkeypatch.setattr(mod, "_describe_via_responses", fake_responses)
    monkeypatch.setattr(mod, "diagram_describe_deployment", lambda: ("gpt-5.4-mini", "preview"))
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
    assert result.apiPath == "responses"
    assert result.modelUsed == "gpt-5.4-mini"
    assert "Total area of all the dotted regions" in seen["prompt"]
    assert seen["deployment"] == "gpt-5.4-mini"
    assert seen["api_version"] == "preview"
    assert seen["mime_type"] == "image/png"
    assert seen["data_base64"] == "AAAA"


def test_describe_falls_back_to_chat_when_responses_fails(monkeypatch):
    """Responses is preferred; chat is only a last resort if Responses keeps failing."""
    tried: list[str] = []

    async def fake_responses(prompt, *, mime_type, data_base64, deployment, api_version):
        tried.append(f"responses:{deployment}")
        raise RuntimeError("responses unavailable")

    async def fake_structured(prompt, schema, images=None, deployment=None, api_version=None):
        tried.append(f"chat:{deployment}")
        return DiagramDescribeResult(diagramText="A triangle ABC.", confidence=0.5)

    monkeypatch.setattr(mod, "_describe_via_responses", fake_responses)
    monkeypatch.setattr(mod, "structured", fake_structured)
    monkeypatch.setattr(mod, "diagram_describe_deployment", lambda: ("gpt-5.4-mini", "preview"))
    monkeypatch.setattr(mod.settings, "azure_openai_deployment", "gpt-5-mini")
    result = asyncio.run(
        describe_diagram_image("image/png", "AAAA", max_retries=0, question_text="Find x.")
    )

    assert result.status == "ready"
    assert result.apiPath == "chat"
    assert result.modelUsed == "gpt-5-mini"
    assert tried == ["responses:gpt-5.4-mini", "chat:None"]


def test_describe_reports_failure_when_every_route_fails(monkeypatch):
    async def fake_responses(prompt, *, mime_type, data_base64, deployment, api_version):
        raise RuntimeError("boom")

    async def fake_structured(prompt, schema, images=None, deployment=None, api_version=None):
        raise RuntimeError("boom")

    monkeypatch.setattr(mod, "_describe_via_responses", fake_responses)
    monkeypatch.setattr(mod, "structured", fake_structured)
    monkeypatch.setattr(mod, "diagram_describe_deployment", lambda: ("gpt-5.4-mini", "preview"))
    monkeypatch.setattr(mod.settings, "azure_openai_deployment", "gpt-5-mini")
    result = asyncio.run(describe_diagram_image("image/png", "AAAA", max_retries=0))
    assert result.status == "failed"
    assert result.diagramText == ""


def test_parse_responses_payload_output_text():
    payload = {
        "output": [
            {
                "type": "message",
                "content": [
                    {
                        "type": "output_text",
                        "text": '{"diagramText": "Two circles.", "confidence": 0.9}',
                    }
                ],
            }
        ]
    }
    result = mod._parse_responses_payload(payload)
    assert result.diagramText == "Two circles."
    assert result.confidence == 0.9
