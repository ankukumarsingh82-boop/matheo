from __future__ import annotations

import base64
import os
from typing import Any

import httpx
from fastapi import HTTPException, UploadFile


async def extract_math_ocr(file: UploadFile) -> dict[str, Any]:
    api_key = os.getenv("AZURE_OPENAI_API_KEY")
    endpoint = _azure_endpoint()
    if not api_key or not endpoint:
        raise HTTPException(
            status_code=503, detail="Azure OpenAI Math OCR is not configured."
        )

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file body is empty.")

    content_type = file.content_type or "application/octet-stream"
    filename = file.filename or "upload"
    is_pdf = content_type == "application/pdf" or filename.lower().endswith(".pdf")
    if not content_type.startswith("image/") and not is_pdf:
        raise HTTPException(
            status_code=400,
            detail="Only image or PDF uploads are supported for wrong-note OCR marking.",
        )

    encoded = base64.b64encode(content).decode("ascii")
    input_file = (
        {
            "type": "input_file",
            "filename": filename,
            "file_data": f"data:application/pdf;base64,{encoded}",
        }
        if is_pdf
        else {
            "type": "input_image",
            "image_url": f"data:{content_type};base64,{encoded}",
        }
    )
    timeout = float(os.getenv("MATH_OCR_TIMEOUT_MS", "600000")) / 1000
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.post(
            f"{endpoint}/openai/v1/responses?api-version={os.getenv('MATH_OCR_AZURE_API_VERSION', 'preview')}",
            headers={
                "api-key": api_key,
                "Content-Type": "application/json",
            },
            json={
                "model": _azure_deployment(),
                "input": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "input_text", "text": _prompt()},
                            input_file,
                        ],
                    }
                ],
                "text": {"format": {"type": "json_object"}},
            },
        )

    if response.status_code >= 400:
        raise HTTPException(
            status_code=503,
            detail=f"Azure OpenAI Math OCR failed ({response.status_code}): {response.text[:300]}",
        )

    payload = response.json()
    output = _output_text(payload)
    parsed = _parse_json(output)
    text = str(parsed.get("text") or parsed.get("latex") or "").strip()
    if not text:
        raise HTTPException(
            status_code=400, detail="Math OCR could not read this image clearly."
        )

    return {
        "text": text,
        "latex": str(parsed.get("latex") or text).strip(),
        "confidence": (
            parsed.get("confidence")
            if isinstance(parsed.get("confidence"), (int, float))
            else None
        ),
        "source": "azure-openai",
    }


def _output_text(payload: dict[str, Any]) -> str:
    if isinstance(payload.get("output_text"), str):
        return payload["output_text"]

    chunks: list[str] = []
    for item in payload.get("output", []):
        for content in item.get("content", []):
            text = content.get("text")
            if isinstance(text, str):
                chunks.append(text)
    return "".join(chunks).strip()


def _parse_json(text: str) -> dict[str, Any]:
    import json

    try:
        return json.loads(text)
    except json.JSONDecodeError as exc:
        start = text.find("{")
        end = text.rfind("}")
        if start >= 0 and end > start:
            return json.loads(text[start : end + 1])
        raise HTTPException(
            status_code=503, detail="Azure OpenAI Math OCR returned invalid JSON."
        ) from exc


def _azure_endpoint() -> str | None:
    endpoint = os.getenv("AZURE_OPENAI_ENDPOINT", "").strip().rstrip("/")
    if endpoint:
        return endpoint
    instance = os.getenv("AZURE_OPENAI_INSTANCE", "").strip()
    if not instance:
        return None
    if instance.startswith(("http://", "https://")):
        return instance.rstrip("/")
    if instance.endswith(".openai.azure.com"):
        return f"https://{instance}"
    return f"https://{instance}.openai.azure.com"


def _azure_deployment() -> str:
    return (
        os.getenv("MATH_OCR_DEPLOYMENT")
        or os.getenv("AZURE_OPENAI_VISION_DEPLOYMENT")
        or os.getenv("AZURE_OPENAI_DEPLOYMENT")
        or os.getenv("MATH_OCR_MODEL")
        or "gpt-5.4-mini"
    )


def _prompt() -> str:
    return (
        "Convert this math image or PDF into clean text and LaTeX, like a Mathpix OCR result. "
        "Preserve all equations, symbols, line breaks, question labels, diagrams captions, and all visible student work. "
        "Return only JSON with keys: text, latex, confidence. Use LaTeX delimiters \\( ... \\) for inline math "
        "and \\[ ... \\] for display math. confidence must be a number from 0 to 1, or null if uncertain."
    )
