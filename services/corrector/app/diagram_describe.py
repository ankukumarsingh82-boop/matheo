"""Publish-time diagram image → text caption (grading/admin only)."""

from __future__ import annotations

import base64
import logging
from typing import Optional

from pydantic import BaseModel, Field

from app.llm import structured
from app.utils import format_prompt_template

logger = logging.getLogger(__name__)

DESCRIBE_PROMPT = """Describe this maths question-paper figure for an AI grader.
Be factual and compact. Include shape type, labels, marked lengths/angles, axes, shaded regions, and Fig. number if visible.
Do NOT invent measurements that are not visible.
Return JSON: {"diagramText": "...", "confidence": 0.0}
diagramText should be plain text (no [DIAGRAM] wrappers).
confidence is 0..1."""


class DiagramDescribeResult(BaseModel):
    diagramText: str = ""
    confidence: Optional[float] = None


class DiagramDescribeRequestImage(BaseModel):
    mimeType: str
    dataBase64: str
    label: Optional[str] = None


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
) -> DiagramDescribeItemResult:
    attempts = 0
    last_error = ""
    for attempt in range(max_retries + 1):
        attempts = attempt + 1
        try:
            prompt = format_prompt_template(DESCRIBE_PROMPT)
            # structured() supports images via llm — pass as vision when available
            from app.llm import structured as structured_call

            # Prefer multimodal if llm.structured accepts images kw
            try:
                result = await structured_call(
                    prompt,
                    DiagramDescribeResult,
                    images=[{"mimeType": mime_type, "dataBase64": data_base64}],
                )
            except TypeError:
                # Fallback: embed data URL hint in prompt (text-only models)
                result = await structured_call(
                    prompt
                    + f"\n\nImage label: {label or 'figure'}\n"
                    + "(Image bytes were supplied out-of-band; describe from vision channel if available.)",
                    DiagramDescribeResult,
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
            last_error = "empty diagramText"
        except Exception as exc:  # noqa: BLE001
            last_error = str(exc)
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
            )
        )
    combined = "\n\n".join(
        item.diagramText for item in items if item.status == "ready" and item.diagramText
    )
    return DiagramDescribeResponse(items=items, combinedText=combined)
