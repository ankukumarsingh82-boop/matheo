"""Publish-time diagram image → text caption (grading/admin only)."""

from __future__ import annotations

import base64
import logging
from typing import Optional

from pydantic import BaseModel, Field

from app.llm import diagram_describe_deployment, settings, structured
from app.utils import format_prompt_template

logger = logging.getLogger(__name__)

DESCRIBE_PROMPT = """Describe this maths question-paper figure for an AI grader.
Be factual and compact. Include shape type, labels, marked lengths/angles, axes, shaded regions, and Fig. number if visible.
Do NOT invent measurements that are not visible.
Return JSON: {"diagramText": "...", "confidence": 0.0}
diagramText should be plain text (no [DIAGRAM] wrappers).
confidence is 0..1."""

# When the question is known, the caption must answer it: a generic caption that
# omits (or miscounts) the feature the question hinges on makes the figure useless.
QUESTION_GROUNDED_DESCRIBE_PROMPT = """Describe this maths question-paper figure for an AI grader who cannot see the image.

Read the question first. It tells you which features of the figure matter.

Question this figure belongs to:
{question_text}

How to describe:
- Start from what the question asks about the figure (shaded/dotted/hatched regions, counts, lengths, angles, labels, axes, points of intersection) and describe those features precisely and exhaustively.
- Then add the remaining structure of the figure: shape types, arrangement, labels, and Fig. number if visible.
- Counting discipline: when the question depends on how many of something there are (regions, intersections, sectors, shaded areas, sides), scan the whole figure systematically, count them one at a time, and state the total explicitly. Re-check the count before answering — a wrong count makes the caption useless.
- Read every labelled point and letter in the figure (including small or faint ones) and say where it sits.
- Be factual and compact. Do NOT invent measurements, labels, or values that are not visible.
- Do not solve the question and do not state the answer — only describe what is drawn.

Return JSON: {{"diagramText": "...", "confidence": 0.0}}
diagramText should be plain text (no [DIAGRAM] wrappers).
confidence is 0..1 — lower it when the image is blurry or you are unsure of a count."""


def build_describe_prompt(question_text: str | None) -> str:
    """Question-grounded prompt when the stem is known, generic caption otherwise."""
    stem = (question_text or "").strip()
    if not stem:
        return format_prompt_template(DESCRIBE_PROMPT)
    return format_prompt_template(
        QUESTION_GROUNDED_DESCRIBE_PROMPT,
        question_text=stem,
    )


class DiagramDescribeResult(BaseModel):
    diagramText: str = ""
    confidence: Optional[float] = None


class DiagramDescribeRequestImage(BaseModel):
    mimeType: str
    dataBase64: str
    label: Optional[str] = None
    # Question stem this figure belongs to; steers the caption toward the
    # features the question actually depends on.
    questionText: Optional[str] = None


class DiagramDescribeRequest(BaseModel):
    images: list[DiagramDescribeRequestImage] = Field(default_factory=list)
    maxRetries: int = 2


class DiagramDescribeItemResult(BaseModel):
    label: Optional[str] = None
    diagramText: str = ""
    confidence: Optional[float] = None
    attempts: int = 0
    status: str = "ready"  # ready | failed


class DiagramDescribeResponse(BaseModel):
    items: list[DiagramDescribeItemResult] = Field(default_factory=list)
    combinedText: str = ""


async def describe_diagram_image(
    mime_type: str,
    data_base64: str,
    *,
    max_retries: int = 2,
    label: Optional[str] = None,
    question_text: Optional[str] = None,
) -> DiagramDescribeItemResult:
    prompt = build_describe_prompt(question_text)
    image = {"mimeType": mime_type, "dataBase64": data_base64}
    deployment, api_version = diagram_describe_deployment()

    attempts = 0
    # The dedicated vision deployment may not serve chat-completions in every
    # Azure resource; fall back to the default chat deployment rather than
    # losing the caption entirely.
    routes: list[tuple[str | None, str | None]] = [(deployment, api_version)]
    if deployment != settings.azure_openai_deployment:
        routes.append((None, None))

    for route_deployment, route_api_version in routes:
        for _ in range(max_retries + 1):
            attempts += 1
            try:
                result = await structured(
                    prompt,
                    DiagramDescribeResult,
                    images=[image],
                    deployment=route_deployment,
                    api_version=route_api_version,
                )
                text = (result.diagramText or "").strip()
                if text:
                    return DiagramDescribeItemResult(
                        label=label,
                        diagramText=text,
                        confidence=result.confidence,
                        attempts=attempts,
                        status="ready",
                    )
                logger.warning(
                    "diagram describe attempt %s returned empty diagramText", attempts
                )
            except Exception as exc:  # noqa: BLE001
                logger.warning("diagram describe attempt %s failed: %s", attempts, exc)

    return DiagramDescribeItemResult(
        label=label,
        diagramText="",
        confidence=None,
        attempts=attempts,
        status="failed",
    )


async def describe_diagrams(request: DiagramDescribeRequest) -> DiagramDescribeResponse:
    items: list[DiagramDescribeItemResult] = []
    for image in request.images:
        items.append(
            await describe_diagram_image(
                image.mimeType,
                image.dataBase64,
                max_retries=request.maxRetries,
                label=image.label,
                question_text=image.questionText,
            )
        )
    combined = "\n\n".join(
        item.diagramText for item in items if item.status == "ready" and item.diagramText
    )
    return DiagramDescribeResponse(items=items, combinedText=combined)
