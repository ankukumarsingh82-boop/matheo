from __future__ import annotations

import base64
import json
import logging
from typing import Sequence

import httpx
from pydantic import ValidationError

from app.llm import get_ocr_config
from app.schemas import OcrAggregate, OcrFileResult, OcrResult, UploadFileMeta
from app.utils import dedupe_text

logger = logging.getLogger(__name__)

MAX_FILES = 10
MAX_FILE_BYTES = 12 * 1024 * 1024

OCR_PROMPT = """Convert this math image or PDF into clean text and LaTeX, like a Mathpix OCR result.
Preserve all equations, symbols, line breaks, question labels, diagram captions, and all visible student work.
Return only JSON with keys: text, latex, confidence.
Use LaTeX delimiters \\( ... \\) for inline math and \\[ ... \\] for display math.
confidence must be a number from 0 to 1, or null if uncertain.

Symbol rules (critical):
- Greek letters must use LaTeX: π → \\(\\pi\\), θ → \\(\\theta\\), α → \\(\\alpha\\), β → \\(\\beta\\).
- Never substitute a Latin letter for a Greek symbol (π is NOT "n" or bare "pi").
- Preserve question numbers and sub-parts exactly (11, 11(a), Q3(ii), etc.).
- Use \\frac{a}{b}, \\sqrt{x}, and matrix environments for fractions, roots, and matrices.
- MCQ options: put each option in its own \\( ... \\) span separated by \\qquad; never wrap all options in one delimiter block.
- Every \\text{...} must have balanced braces; never emit \\text{a} } with a stray closing brace.
- Nested exponents: preserve superscripts (e.g. x^{n} inside e^{x^{n}}); never replace a superscript with a slash.
- Logarithms: preserve log and ln exactly; never misread log as 1og or 10g.
- Roots: always \\sqrt{expression}, never omit the radical when visible in the source.
- Fractions: always \\frac{numerator}{denominator}; preserve numerator/denominator orientation."""

ANSWER_SHEET_OCR_PROMPT = """Convert this CBSE maths **student answer sheet** image or PDF into clean text and LaTeX.
Focus on student handwriting, ticks, circles, underlines, and all visible working.
Return only JSON with keys: text, latex, confidence.
Use LaTeX delimiters \\( ... \\) for inline math and \\[ ... \\] for display math.
confidence must be a number from 0 to 1; use values below 0.8 when handwriting is ambiguous.

Symbol rules (critical):
- Greek letters: π → \\(\\pi\\), θ → \\(\\theta\\). Never read π as digit 2 or letter n.
- Distinguish digit 1 vs letter l, 0 vs O, and especially 2 vs π (curved pi symbol).
- For MCQs: if an option is circled, ticked, or underlined, output a line like SELECTED: B (or the option letter).
- Preserve question numbers exactly (11, 11(a), Q3(ii), etc.).
- Use \\frac{a}{b}, \\sqrt{x} for fractions and roots.
- Preserve all student working lines in order; do not omit intermediate steps.
- Preserve leading minus signs (e.g. -3a, -tan t) and all superscripts (e.g. cos^{{2}} t, x^{{2}}) exactly as written.
- Logarithms: preserve log and ln exactly (log x, ln y, log both sides). Never read log as 1og/10g and never drop lines like "taking log on both sides".
- Nested exponents: preserve superscripts; never replace a superscript with a slash."""

_OCR_PROMPTS: dict[str, str] = {
    "default": OCR_PROMPT,
    "answer_sheet": ANSWER_SHEET_OCR_PROMPT,
}


def _prompt_for_document_type(document_type: str) -> str:
    return _OCR_PROMPTS.get(document_type, OCR_PROMPT)


def validate_files(files: Sequence[UploadFileMeta]) -> None:
    if not files:
        raise ValueError("At least one file is required")
    if len(files) > MAX_FILES:
        raise ValueError(f"Maximum {MAX_FILES} files allowed per upload group")
    for f in files:
        if len(f.data) > MAX_FILE_BYTES:
            raise ValueError(f"File {f.filename} exceeds 12 MB limit")
        if not (
            f.content_type.startswith("image/")
            or f.content_type == "application/pdf"
        ):
            raise ValueError(
                f"File {f.filename} has unsupported type {f.content_type}; "
                "only image/* and application/pdf are accepted"
            )


def _mime_for_file(file: UploadFileMeta) -> str:
    if file.content_type == "application/pdf":
        return "application/pdf"
    return file.content_type or "image/jpeg"


def _build_content_part(file: UploadFileMeta) -> dict:
    mime = _mime_for_file(file)
    b64 = base64.b64encode(file.data).decode("ascii")
    data_url = f"data:{mime};base64,{b64}"

    if mime == "application/pdf":
        return {
            "type": "input_file",
            "filename": file.filename,
            "file_data": data_url,
        }
    return {"type": "input_image", "image_url": data_url}


def _stringify_ocr_chunk(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        parts: list[str] = []
        for item in value:
            if isinstance(item, dict):
                chunk = item.get("content") or item.get("text") or item.get("latex") or ""
                if chunk:
                    parts.append(str(chunk))
            elif item and str(item).strip().lower() != "latex":
                parts.append(str(item))
        return "\n\n".join(parts)
    if isinstance(value, dict):
        return str(value.get("content") or value.get("text") or value.get("latex") or "")
    return str(value)


def _coerce_ocr_fields(parsed: dict) -> dict:
    """Normalize varying OCR JSON shapes into text/latex/confidence."""
    if not isinstance(parsed, dict):
        text = _stringify_ocr_chunk(parsed)
        return {"text": text, "latex": text, "confidence": None}

    if "text" not in parsed and "pages" in parsed:
        parts: list[str] = []
        pages = parsed.get("pages") or []
        if isinstance(pages, list):
            for page in pages:
                if isinstance(page, dict):
                    chunk = page.get("text") or page.get("latex") or page.get("content") or ""
                    if chunk:
                        parts.append(_stringify_ocr_chunk(chunk))
                elif page:
                    parts.append(_stringify_ocr_chunk(page))
        parsed["text"] = "\n\n".join(parts)

    if "text" in parsed:
        parsed["text"] = _stringify_ocr_chunk(parsed["text"])
    if "latex" in parsed:
        parsed["latex"] = _stringify_ocr_chunk(parsed["latex"])

    if not str(parsed.get("latex") or "").strip():
        parsed["latex"] = parsed.get("text", "")

    if not str(parsed.get("text") or "").strip():
        parsed["text"] = parsed.get("latex", "")

    confidence = parsed.get("confidence")
    if confidence is not None:
        try:
            parsed["confidence"] = float(confidence)
        except (TypeError, ValueError):
            parsed["confidence"] = None

    return parsed


def _parse_ocr_response(payload: dict) -> OcrFileResult:
    """Extract JSON OCR result from Azure Responses API payload."""
    if "output" in payload:
        for item in payload.get("output", []):
            if item.get("type") == "message":
                for content in item.get("content", []):
                    if content.get("type") == "output_text":
                        text = content.get("text", "")
                        try:
                            parsed = _coerce_ocr_fields(json.loads(text))
                            return OcrFileResult.model_validate(parsed)
                        except (json.JSONDecodeError, ValidationError):
                            fallback = _coerce_ocr_fields(
                                {"text": text, "latex": text, "confidence": None}
                            )
                            return OcrFileResult.model_validate(fallback)

    if "choices" in payload:
        message = payload["choices"][0]["message"]["content"]
        try:
            parsed = _coerce_ocr_fields(json.loads(message))
            return OcrFileResult.model_validate(parsed)
        except (json.JSONDecodeError, KeyError, IndexError, ValidationError):
            fallback = _coerce_ocr_fields(
                {"text": str(message), "latex": str(message), "confidence": None}
            )
            return OcrFileResult.model_validate(fallback)

    raise RuntimeError("Unexpected OCR API response format")


def _prefer_ocr_text(text: str, latex: str | None) -> str:
    """Prefer LaTeX-delimited OCR when available; otherwise use plain text."""
    if latex and latex.strip():
        if r"\(" in latex or r"\[" in latex or r"\\(" in latex or r"\\[" in latex:
            return latex
        if not text or text.strip() == latex.strip():
            return latex
    return text or latex or ""


async def ocr_single_file(
    file: UploadFileMeta,
    document_type: str = "default",
) -> OcrFileResult:
    config = get_ocr_config()
    endpoint = config["endpoint"]
    api_version = config["api_version"]
    url = f"{endpoint}/openai/v1/responses?api-version={api_version}"

    body = {
        "model": config["deployment"],
        "input": [
            {
                "role": "user",
                "content": [
                    {"type": "input_text", "text": _prompt_for_document_type(document_type)},
                    _build_content_part(file),
                ],
            }
        ],
        "text": {"format": {"type": "json_object"}},
    }

    timeout = httpx.Timeout(config["timeout_ms"] / 1000)
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.post(
            url,
            headers={
                "api-key": config["api_key"],
                "Content-Type": "application/json",
            },
            json=body,
        )
        response.raise_for_status()
        return _parse_ocr_response(response.json())


async def ocr_files(
    files: Sequence[UploadFileMeta],
    document_type: str = "default",
) -> tuple[list[OcrResult], OcrAggregate]:
    validate_files(files)

    results: list[OcrResult] = []
    confidences: list[float] = []
    text_parts: list[str] = []

    for index, file in enumerate(files):
        try:
            ocr = await ocr_single_file(file, document_type=document_type)
        except Exception as exc:
            raise RuntimeError(f"OCR failed for file {file.filename}: {exc}") from exc

        combined_text = _prefer_ocr_text(ocr.text, ocr.latex)
        combined_text = dedupe_text(combined_text)

        results.append(
            OcrResult(
                text=combined_text,
                latex=ocr.latex,
                confidence=ocr.confidence,
                fileIndex=index,
                fileName=file.filename,
            )
        )
        text_parts.append(f"File {index + 1}: {file.filename}\n{combined_text}")
        if ocr.confidence is not None:
            confidences.append(ocr.confidence)

    aggregate_confidence = min(confidences) if confidences else None
    aggregate = OcrAggregate(
        text="\n\n".join(text_parts),
        confidence=aggregate_confidence,
    )
    return results, aggregate
