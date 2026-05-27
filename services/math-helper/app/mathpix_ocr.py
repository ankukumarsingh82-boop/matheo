import base64
import os
from typing import Any

import httpx
from fastapi import HTTPException, UploadFile


async def extract_mathpix(file: UploadFile) -> dict[str, Any]:
    app_id = os.getenv("MATHPIX_APP_ID")
    app_key = os.getenv("MATHPIX_APP_KEY")
    if not app_id or not app_key:
        raise HTTPException(status_code=503, detail="Mathpix is not configured.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file body is empty.")

    content_type = file.content_type or "application/octet-stream"
    if not content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Only image uploads are supported for wrong-note OCR marking.")

    src = f"data:{content_type};base64,{base64.b64encode(content).decode('ascii')}"
    timeout = float(os.getenv("MATHPIX_TIMEOUT_MS", "180000")) / 1000
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.post(
            "https://api.mathpix.com/v3/text",
            headers={"app_id": app_id, "app_key": app_key},
            json={
                "src": src,
                "formats": ["text", "latex_styled"],
                "data_options": {"include_asciimath": True, "include_latex": True},
            },
        )

    if response.status_code >= 400:
        raise HTTPException(status_code=503, detail=f"Mathpix failed ({response.status_code}): {response.text[:300]}")

    payload = response.json()
    text = str(payload.get("text") or payload.get("latex_styled") or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Math OCR could not read this image clearly.")

    return {
        "text": text,
        "latex": payload.get("latex_styled"),
        "confidence": payload.get("confidence") if isinstance(payload.get("confidence"), (int, float)) else None,
        "source": "mathpix",
    }
