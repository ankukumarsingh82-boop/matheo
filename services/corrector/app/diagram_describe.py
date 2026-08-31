"""Publish-time diagram image → text caption (grading/admin only)."""

from __future__ import annotations

import json
import logging
from typing import Any, Optional

import httpx
from pydantic import BaseModel, Field

from app.llm import diagram_describe_deployment, get_ocr_config, settings, structured
from app.prompt_pack import prompts_for
from app.utils import format_prompt_template

logger = logging.getLogger(__name__)


def build_describe_prompt(
    question_text: str | None,
    subject: str | None = None,
) -> str:
    """Question-grounded prompt when the stem is known, generic caption otherwise."""
    pack = prompts_for(subject)
    stem = (question_text or "").strip()
    if not stem:
        return format_prompt_template(pack.describe)
    return format_prompt_template(
        pack.describe_grounded,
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
    subject: Optional[str] = None


class DiagramDescribeItemResult(BaseModel):
    label: Optional[str] = None
    diagramText: str = ""
    confidence: Optional[float] = None
    attempts: int = 0
    status: str = "ready"  # ready | failed
    modelUsed: Optional[str] = None
    apiPath: Optional[str] = None  # responses | chat


class DiagramDescribeResponse(BaseModel):
    items: list[DiagramDescribeItemResult] = Field(default_factory=list)
    combinedText: str = ""


def _extract_json_object(text: str) -> dict[str, Any]:
    raw = (text or "").strip()
    if not raw:
        raise ValueError("empty response text")
    fence = None
    if "```" in raw:
        start = raw.find("```")
        chunk = raw[start + 3 :]
        if chunk.lstrip().startswith("json"):
            chunk = chunk.lstrip()[4:]
        end = chunk.find("```")
        fence = (chunk[:end] if end >= 0 else chunk).strip()
    candidate = fence or raw
    try:
        parsed = json.loads(candidate)
    except json.JSONDecodeError:
        left = candidate.find("{")
        right = candidate.rfind("}")
        if left < 0 or right <= left:
            raise
        parsed = json.loads(candidate[left : right + 1])
    if not isinstance(parsed, dict):
        raise ValueError("response JSON is not an object")
    return parsed


def _parse_responses_payload(payload: dict[str, Any]) -> DiagramDescribeResult:
    """Extract DiagramDescribeResult from Azure Responses API payload."""
    texts: list[str] = []
    if "output" in payload:
        for item in payload.get("output", []) or []:
            if not isinstance(item, dict) or item.get("type") != "message":
                continue
            for content in item.get("content", []) or []:
                if isinstance(content, dict) and content.get("type") == "output_text":
                    texts.append(str(content.get("text") or ""))
    if not texts and "choices" in payload:
        try:
            message = payload["choices"][0]["message"]["content"]
            texts.append(str(message))
        except (KeyError, IndexError, TypeError):
            pass
    if not texts:
        raise RuntimeError("Unexpected diagram-describe Responses API format")
    parsed = _extract_json_object("\n".join(texts))
    return DiagramDescribeResult.model_validate(parsed)


async def _describe_via_responses(
    prompt: str,
    *,
    mime_type: str,
    data_base64: str,
    deployment: str,
    api_version: str,
) -> DiagramDescribeResult:
    """Same Azure Responses path as OCR — required for gpt-5.4-mini on this resource."""
    config = get_ocr_config()
    endpoint = str(config["endpoint"]).rstrip("/")
    api_key = str(config["api_key"])
    timeout_ms = int(config["timeout_ms"])
    url = f"{endpoint}/openai/v1/responses?api-version={api_version}"
    mime = (mime_type or "image/png").strip() or "image/png"
    data = (data_base64 or "").strip()
    if not data:
        raise ValueError("empty diagram image")
    data_url = f"data:{mime};base64,{data}"
    body = {
        "model": deployment,
        "input": [
            {
                "role": "user",
                "content": [
                    {"type": "input_text", "text": prompt},
                    {"type": "input_image", "image_url": data_url},
                ],
            }
        ],
        "text": {"format": {"type": "json_object"}},
    }
    headers = {
        "api-key": api_key,
        "Content-Type": "application/json",
    }
    timeout = httpx.Timeout(timeout_ms / 1000)
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.post(url, headers=headers, json=body)
        response.raise_for_status()
        return _parse_responses_payload(response.json())


async def describe_diagram_image(
    mime_type: str,
    data_base64: str,
    *,
    max_retries: int = 2,
    label: Optional[str] = None,
    question_text: Optional[str] = None,
    subject: Optional[str] = None,
) -> DiagramDescribeItemResult:
    prompt = build_describe_prompt(question_text, subject=subject)
    image = {"mimeType": mime_type, "dataBase64": data_base64}
    deployment, api_version = diagram_describe_deployment()

    attempts = 0
    last_error: Exception | None = None

    # Prefer Responses API (same as OCR). gpt-5.4-mini returns 404 on chat/completions
    # with api-version=preview on this Azure resource.
    for _ in range(max_retries + 1):
        attempts += 1
        try:
            result = await _describe_via_responses(
                prompt,
                mime_type=mime_type,
                data_base64=data_base64,
                deployment=deployment,
                api_version=api_version,
            )
            text = (result.diagramText or "").strip()
            if text:
                logger.info(
                    "diagram describe ok via responses model=%s label=%s attempts=%s",
                    deployment,
                    label or "(none)",
                    attempts,
                )
                return DiagramDescribeItemResult(
                    label=label,
                    diagramText=text,
                    confidence=result.confidence,
                    attempts=attempts,
                    status="ready",
                    modelUsed=deployment,
                    apiPath="responses",
                )
            logger.warning(
                "diagram describe responses attempt %s returned empty diagramText", attempts
            )
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            logger.warning(
                "diagram describe responses attempt %s failed (model=%s): %s",
                attempts,
                deployment,
                exc,
            )

    # Last resort: chat deployment via LangChain (may be a weaker model).
    chat_deployment = settings.azure_openai_deployment
    if chat_deployment and chat_deployment != deployment:
        for _ in range(max_retries + 1):
            attempts += 1
            try:
                result = await structured(
                    prompt,
                    DiagramDescribeResult,
                    images=[image],
                    deployment=None,
                    api_version=None,
                )
                text = (result.diagramText or "").strip()
                if text:
                    logger.warning(
                        "diagram describe fell back to chat model=%s label=%s attempts=%s",
                        chat_deployment,
                        label or "(none)",
                        attempts,
                    )
                    return DiagramDescribeItemResult(
                        label=label,
                        diagramText=text,
                        confidence=result.confidence,
                        attempts=attempts,
                        status="ready",
                        modelUsed=chat_deployment,
                        apiPath="chat",
                    )
                logger.warning(
                    "diagram describe chat attempt %s returned empty diagramText", attempts
                )
            except Exception as exc:  # noqa: BLE001
                last_error = exc
                logger.warning("diagram describe chat attempt %s failed: %s", attempts, exc)

    if last_error:
        logger.warning("diagram describe giving up after %s attempts: %s", attempts, last_error)
    return DiagramDescribeItemResult(
        label=label,
        diagramText="",
        confidence=None,
        attempts=attempts,
        status="failed",
        modelUsed=None,
        apiPath=None,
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
                subject=request.subject,
            )
        )
    combined = "\n\n".join(
        item.diagramText for item in items if item.status == "ready" and item.diagramText
    )
    return DiagramDescribeResponse(items=items, combinedText=combined)
