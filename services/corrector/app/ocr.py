from __future__ import annotations

import asyncio
import base64
import inspect
import json
import logging
import os
import time
from collections.abc import Awaitable, Callable
from typing import Any, Sequence

import httpx
from pydantic import ValidationError

from app.concurrency_limits import clamp_int
from app.llm import get_ocr_config
from app.prompt_pack import prompts_for
from app.schemas import OcrAggregate, OcrFileResult, OcrResult, UploadFileMeta
from app.trace import get_trace_label, write_trace
from app.utils import dedupe_text, format_prompt_template

logger = logging.getLogger(__name__)

MAX_FILES = max(1, int(os.getenv("CORRECTOR_MAX_FILES", "40")))
MAX_FILE_BYTES = 12 * 1024 * 1024
OCR_MAX_ATTEMPTS = max(1, int(os.getenv("OCR_MAX_ATTEMPTS", "3")))
OCR_CONCURRENCY = clamp_int("OCR_CONCURRENCY", default=3, lo=1, hi=10)
OCR_RETRY_BASE_DELAY_S = 2.0
OCR_RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


def _parse_timeout_schedule(raw: str, default: list[float]) -> list[float]:
    """Parse "8,14,25" into [8.0, 14.0, 25.0]; fall back to default on any bad input."""
    try:
        values = [float(part.strip()) for part in raw.split(",") if part.strip()]
    except ValueError:
        return default
    return values if values else default


OCR_CONNECT_TIMEOUT_SCHEDULE_S = _parse_timeout_schedule(
    os.getenv("OCR_CONNECT_TIMEOUT_SCHEDULE_S", ""), [8.0, 14.0, 25.0]
)


def connect_timeout_for_attempt(attempt: int) -> float:
    """attempt is 1-based; attempts beyond the schedule use the last value."""
    index = min(max(attempt, 1), len(OCR_CONNECT_TIMEOUT_SCHEDULE_S)) - 1
    return OCR_CONNECT_TIMEOUT_SCHEDULE_S[index]
# Azure often drops or 400s a reasoning Responses call; retry cheaper, then none.
OCR_REASONING_FALLBACK = {
    "xhigh": "high",
    "high": "medium",
    "medium": "low",
    "low": None,
    "minimal": None,
}
OCR_REASONING_DROP_STATUS_CODES = {400, 502, 503, 504}
OCR_DEFAULT_REASONING_MAX_OUTPUT_TOKENS = 16_384
OCR_DEFAULT_REASONING_TIMEOUT_MS = 120_000

_STEM_SAFE_KEYS = ("questionNumber", "questionLabel", "question", "passage")
_OFF_REASONING = frozenset({"", "none", "off", "0", "false"})


def reasoning_effort_for_ocr(
    document_type: str,
    *,
    override: str | None = None,
) -> str | None:
    """Foundry playground uses medium reasoning; the Responses default does not.

    Homework answer-sheet OCR matches playground only with medium. Question-paper
    OCR stays on the API default unless MATH_OCR_REASONING_EFFORT is set.
    """
    if override is not None:
        effort = override.strip()
        return None if effort.lower() in _OFF_REASONING else effort
    env = (os.getenv("MATH_OCR_REASONING_EFFORT") or "").strip()
    if env:
        return None if env.lower() in _OFF_REASONING else env
    if document_type == "answer_sheet":
        return "medium"
    return None


def next_ocr_reasoning_fallback(effort: str | None) -> tuple[bool, str | None]:
    """If this reasoning effort failed, whether to retry cheaper (including no reasoning)."""
    if not effort:
        return False, None
    key = effort.strip().lower()
    if key in OCR_REASONING_FALLBACK:
        return True, OCR_REASONING_FALLBACK[key]
    return True, None


def ocr_max_output_tokens(reasoning_effort: str | None) -> int | None:
    raw = (os.getenv("MATH_OCR_MAX_OUTPUT_TOKENS") or "").strip()
    if raw.lower() in {"none", "off", "false", "0"}:
        return None
    if raw:
        return max(1, int(raw))
    if reasoning_effort:
        return OCR_DEFAULT_REASONING_MAX_OUTPUT_TOKENS
    return None


def apply_ocr_reasoning(body: dict[str, Any], effort: str | None) -> None:
    body.pop("reasoning", None)
    body.pop("max_output_tokens", None)
    if not effort:
        return
    body["reasoning"] = {"effort": effort}
    tokens = ocr_max_output_tokens(effort)
    if tokens:
        body["max_output_tokens"] = tokens


def ocr_request_timeout(config: dict[str, Any], *, reasoning: bool, attempt: int = 1) -> httpx.Timeout:
    full_s = max(1.0, float(config["timeout_ms"]) / 1000)
    connect_s = connect_timeout_for_attempt(attempt)
    if not reasoning:
        return httpx.Timeout(full_s, connect=connect_s)
    raw = (os.getenv("MATH_OCR_REASONING_TIMEOUT_MS") or "").strip()
    reasoning_ms = int(raw) if raw.isdigit() else OCR_DEFAULT_REASONING_TIMEOUT_MS
    reasoning_s = min(full_s, max(15.0, reasoning_ms / 1000))
    return httpx.Timeout(connect=connect_s, read=reasoning_s, write=120.0, pool=30.0)


def question_stems_for_ocr(questions: Sequence[Any] | None) -> list[dict[str, Any]]:
    """Strip solutions and extra fields — stems are a decoder prior, never an answer key."""
    stems: list[dict[str, Any]] = []
    for item in questions or []:
        if hasattr(item, "model_dump"):
            raw = item.model_dump(exclude={"solution"})
        elif isinstance(item, dict):
            raw = {k: v for k, v in item.items() if k != "solution"}
        else:
            continue
        stem = {k: raw[k] for k in _STEM_SAFE_KEYS if k in raw and raw[k] is not None}
        if stem.get("questionNumber") is not None or stem.get("question"):
            stems.append(stem)
    return stems


def build_answer_sheet_ocr_prompt(
    question_stems: Sequence[dict[str, Any]] | None = None,
    subject: str | None = None,
) -> str:
    stems = list(question_stems) if question_stems is not None else []
    questions_json = json.dumps(stems, ensure_ascii=False) if stems else "(none)"
    return format_prompt_template(
        prompts_for(subject).answer_sheet_ocr,
        questions_json=questions_json,
    )


def _prompt_for_document_type(
    document_type: str,
    question_stems: Sequence[dict[str, Any]] | None = None,
    subject: str | None = None,
) -> str:
    if document_type == "answer_sheet":
        return build_answer_sheet_ocr_prompt(question_stems, subject=subject)
    return prompts_for(subject).ocr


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
    question_stems: Sequence[dict[str, Any]] | None = None,
    *,
    image_first: bool = False,
    reasoning_effort: str | None = None,
    subject: str | None = None,
) -> OcrFileResult:
    config = get_ocr_config()
    endpoint = config["endpoint"]
    api_version = config["api_version"]
    url = f"{endpoint}/openai/v1/responses?api-version={api_version}"
    prompt = _prompt_for_document_type(
        document_type, question_stems=question_stems, subject=subject
    )

    text_part = {"type": "input_text", "text": prompt}
    image_part = _build_content_part(file)
    content = [image_part, text_part] if image_first else [text_part, image_part]

    body: dict[str, Any] = {
        "model": config["deployment"],
        "input": [
            {
                "role": "user",
                "content": content,
            }
        ],
        "text": {"format": {"type": "json_object"}},
    }
    current_effort = reasoning_effort if reasoning_effort else reasoning_effort_for_ocr(document_type)
    apply_ocr_reasoning(body, current_effort)

    default_timeout = ocr_request_timeout(config, reasoning=False)
    headers = {
        "api-key": config["api_key"],
        "Content-Type": "application/json",
    }

    last_error: Exception | None = None
    async with httpx.AsyncClient(timeout=default_timeout) as client:
        for attempt in range(1, OCR_MAX_ATTEMPTS + 1):
            request_timeout = ocr_request_timeout(
                config, reasoning=bool(current_effort), attempt=attempt
            )
            try:
                response = await client.post(
                    url, headers=headers, json=body, timeout=request_timeout,
                )
                if (
                    current_effort
                    and response.status_code in OCR_REASONING_DROP_STATUS_CODES
                ):
                    can_fallback, next_effort = next_ocr_reasoning_fallback(current_effort)
                    logger.warning(
                        "OCR %s HTTP %s with reasoning=%s; retrying with %s",
                        file.filename,
                        response.status_code,
                        current_effort,
                        next_effort or "api-default",
                    )
                    current_effort = next_effort
                    apply_ocr_reasoning(body, current_effort)
                    if not can_fallback or attempt >= OCR_MAX_ATTEMPTS:
                        response.raise_for_status()
                    continue

                if response.status_code in OCR_RETRYABLE_STATUS_CODES:
                    retry_after = response.headers.get("retry-after")
                    delay_s = (
                        float(retry_after)
                        if retry_after and retry_after.isdigit()
                        else OCR_RETRY_BASE_DELAY_S * (2 ** (attempt - 1))
                    )
                    logger.warning(
                        "OCR rate-limited for %s (HTTP %s) — retry %s/%s in %.1fs",
                        file.filename,
                        response.status_code,
                        attempt,
                        OCR_MAX_ATTEMPTS,
                        delay_s,
                    )
                    if attempt >= OCR_MAX_ATTEMPTS:
                        response.raise_for_status()
                    await asyncio.sleep(delay_s)
                    continue

                response.raise_for_status()
                result = _parse_ocr_response(response.json())
                logger.info(
                    "OCR success file=%s document_type=%s effort=%s attempt=%s/%s",
                    file.filename,
                    document_type,
                    current_effort or "none",
                    attempt,
                    OCR_MAX_ATTEMPTS,
                )
                write_trace(
                    "ocr",
                    prompt=prompt,
                    response={
                        "filename": file.filename,
                        "documentType": document_type,
                        "stemGrounded": document_type == "answer_sheet",
                        "stemCount": len(question_stems or []),
                        "stems": list(question_stems or []),
                        "reasoningEffort": (body.get("reasoning") or {}).get("effort"),
                        "text": result.text,
                        "latex": result.latex,
                        "confidence": result.confidence,
                    },
                    label=get_trace_label() or f"ocr_{file.filename}",
                )
                return result
            except (httpx.HTTPStatusError, httpx.RequestError) as exc:
                last_error = exc
                can_fallback, next_effort = next_ocr_reasoning_fallback(current_effort)
                status = exc.response.status_code if isinstance(exc, httpx.HTTPStatusError) else None

                if isinstance(exc, httpx.RequestError):
                    # ReadTimeout on a reasoning call usually means the model
                    # is too slow; drop effort instead of retrying medium 3×.
                    if isinstance(exc, httpx.ReadTimeout) and can_fallback:
                        logger.warning(
                            "OCR %s read timeout with reasoning=%s — retry %s/%s with %s",
                            file.filename,
                            current_effort,
                            attempt,
                            OCR_MAX_ATTEMPTS,
                            next_effort or "api-default",
                        )
                        current_effort = next_effort
                        apply_ocr_reasoning(body, current_effort)
                        if attempt >= OCR_MAX_ATTEMPTS:
                            raise
                        continue
                    # Transport failure: request never reached Azure (or reply was lost).
                    # The request content was fine — retry the SAME effort immediately.
                    logger.warning(
                        "OCR %s transport error with reasoning=%s (%s) — retry %s/%s same effort",
                        file.filename,
                        current_effort or "api-default",
                        str(exc).strip() or type(exc).__name__,
                        attempt,
                        OCR_MAX_ATTEMPTS,
                    )
                    if attempt >= OCR_MAX_ATTEMPTS:
                        raise
                    continue

                drop_reasoning = can_fallback and status in OCR_REASONING_DROP_STATUS_CODES
                if drop_reasoning:
                    logger.warning(
                        "OCR %s failed with reasoning=%s (%s); retrying with %s",
                        file.filename,
                        current_effort,
                        exc,
                        next_effort or "api-default",
                    )
                    current_effort = next_effort
                    apply_ocr_reasoning(body, current_effort)
                    if attempt >= OCR_MAX_ATTEMPTS:
                        raise
                    continue

                if isinstance(exc, httpx.HTTPStatusError):
                    if status not in OCR_RETRYABLE_STATUS_CODES or attempt >= OCR_MAX_ATTEMPTS:
                        raise
                    delay_s = OCR_RETRY_BASE_DELAY_S * (2 ** (attempt - 1))
                    logger.warning(
                        "OCR HTTP error for %s (HTTP %s) — retry %s/%s in %.1fs",
                        file.filename,
                        status,
                        attempt,
                        OCR_MAX_ATTEMPTS,
                        delay_s,
                    )
                    await asyncio.sleep(delay_s)
                    continue

                raise

    if last_error:
        raise last_error
    raise RuntimeError(f"OCR failed for {file.filename} after {OCR_MAX_ATTEMPTS} attempts")


OcrProgressCallback = Callable[[int, int, str], Awaitable[None] | None]


async def _notify_ocr_progress(
    on_progress: OcrProgressCallback | None,
    done: int,
    total: int,
    filename: str = "",
) -> None:
    if on_progress is None:
        return
    result = on_progress(done, total, filename)
    if inspect.isawaitable(result):
        await result


async def ocr_files(
    files: Sequence[UploadFileMeta],
    document_type: str = "default",
    question_stems: Sequence[dict[str, Any]] | None = None,
    on_progress: OcrProgressCallback | None = None,
    subject: str | None = None,
) -> tuple[list[OcrResult], OcrAggregate]:
    validate_files(files)
    await _notify_ocr_progress(on_progress, 0, 0, "")
    if document_type == "answer_sheet":
        from app.answer_sheet_preprocess import prepare_answer_sheet_files_for_ocr

        files = await prepare_answer_sheet_files_for_ocr(files, max_files=MAX_FILES)
    stems = list(question_stems) if question_stems is not None else None
    semaphore = asyncio.Semaphore(OCR_CONCURRENCY)
    await _notify_ocr_progress(on_progress, 0, len(files), "")
    completed = 0
    progress_lock = asyncio.Lock()

    async def _one(index: int, file: UploadFileMeta) -> tuple[int, OcrFileResult]:
        nonlocal completed
        async with semaphore:
            started = time.perf_counter()
            try:
                ocr = await ocr_single_file(
                    file,
                    document_type=document_type,
                    question_stems=stems,
                    subject=subject,
                )
            except Exception as exc:
                elapsed_ms = int((time.perf_counter() - started) * 1000)
                logger.warning(
                    "OCR failed for file %s after %sms: %s",
                    file.filename,
                    elapsed_ms,
                    exc,
                )
                raise RuntimeError(f"OCR failed for file {file.filename}: {exc}") from exc
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            logger.info(
                "OCR completed file=%s document_type=%s elapsed_ms=%s",
                file.filename,
                document_type,
                elapsed_ms,
            )
        async with progress_lock:
            completed += 1
            done = completed
        await _notify_ocr_progress(on_progress, done, len(files), file.filename)
        return index, ocr

    gathered = await asyncio.gather(
        *(_one(index, file) for index, file in enumerate(files))
    )
    ordered = sorted(gathered, key=lambda pair: pair[0])

    results: list[OcrResult] = []
    confidences: list[float] = []
    text_parts: list[str] = []
    raw_text_parts: list[str] = []
    latex_parts: list[str] = []

    for index, ocr in ordered:
        file = files[index]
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
        raw_text_parts.append(f"File {index + 1}: {file.filename}\n{ocr.text}")
        latex_parts.append(f"File {index + 1}: {file.filename}\n{ocr.latex}")
        if ocr.confidence is not None:
            confidences.append(ocr.confidence)

    aggregate_confidence = min(confidences) if confidences else None
    aggregate = OcrAggregate(
        text="\n\n".join(text_parts),
        rawText="\n\n".join(raw_text_parts),
        latex="\n\n".join(latex_parts),
        confidence=aggregate_confidence,
    )
    return results, aggregate
