import base64
import os
from typing import Any

import httpx
from fastapi import HTTPException, UploadFile


async def extract_math_ocr(file: UploadFile) -> dict[str, Any]:
    api_key = (
        os.getenv("OPENAI_API_KEY")
        or os.getenv("AI_VISION_API_KEY")
        or os.getenv("AI_LLM_API_KEY")
    )
    if not api_key:
        raise HTTPException(
            status_code=503, detail="OpenAI Math OCR is not configured."
        )

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file body is empty.")

    content_type = file.content_type or "application/octet-stream"
    if not content_type.startswith("image/"):
        raise HTTPException(
            status_code=400,
            detail="Only image uploads are supported for wrong-note OCR marking.",
        )

    src = f"data:{content_type};base64,{base64.b64encode(content).decode('ascii')}"
    timeout = float(os.getenv("MATH_OCR_TIMEOUT_MS", "180000")) / 1000
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.post(
            "https://api.openai.com/v1/responses",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": os.getenv("MATH_OCR_MODEL", "gpt-5.4-mini"),
                "input": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "input_text", "text": _prompt()},
                            {"type": "input_image", "image_url": src},
                        ],
                    }
                ],
                "text": {"format": {"type": "json_object"}},
            },
        )

    if response.status_code >= 400:
        raise HTTPException(
            status_code=503,
            detail=f"OpenAI Math OCR failed ({response.status_code}): {response.text[:300]}",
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
        "source": "openai",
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
            status_code=503, detail="OpenAI Math OCR returned invalid JSON."
        ) from exc


def _prompt() -> str:
    return (
        "Convert this math image into clean text and LaTeX, like a Mathpix OCR result. "
        "Preserve all equations, symbols, line breaks, question labels, diagrams captions, and student work. "
        "Return only JSON with keys: text, latex, confidence. Use LaTeX delimiters \\( ... \\) for inline math "
        "and \\[ ... \\] for display math. confidence must be a number from 0 to 1, or null if uncertain."
    )
