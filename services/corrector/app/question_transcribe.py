"""Per-question vision transcription for layout-v2."""

from __future__ import annotations

import asyncio
import base64
import io
import logging
import os
from typing import Literal, Optional

import httpx
from pydantic import BaseModel, Field

from app.llm import structured
from app.prompt_pack import prompts_for
from app.segmenter import Segment

logger = logging.getLogger(__name__)

TRANSCRIBE_CONCURRENCY = max(1, int(os.getenv("TRANSCRIBE_CONCURRENCY", "5")))
TRANSCRIBE_ATTEMPTS = 3
CROP_MARGIN_IN = 0.15
CROP_DPI = 150


class TranscribeOption(BaseModel):
    key: str
    text: str


class TranscribeBranch(BaseModel):
    label: str
    text: str
    subParts: list[str] = Field(default_factory=list)


class TranscribeSubPart(BaseModel):
    label: str
    text: str
    marks: int | None = None


class QuestionTranscription(BaseModel):
    stem: str
    passage: str | None = None
    options: list[TranscribeOption] | None = None
    orBranches: list[TranscribeBranch] | None = None
    subParts: list[TranscribeSubPart] | None = None
    tablesMarkdown: list[str] = Field(default_factory=list)
    questionType: Literal[
        "mcq",
        "short_answer",
        "long_answer",
        "case_study",
        "assertion_reason",
        "numerical",
    ] = "short_answer"
    figurePresent: bool = False
    confidence: float = 0.0
    validationIssues: list[str] = Field(default_factory=list)
    printedNumber: int | None = None
    containsOtherQuestionStart: bool = False


def crop_box_px(
    *,
    y_start: float,
    y_end: float,
    page_width: float,
    page_height: float,
    px_width: int,
    px_height: int,
    marks_band: tuple[float, float] | None = None,
) -> tuple[int, int, int, int]:
    """Return (left, top, right, bottom) raster pixels for a segment crop.

    ``y_start``/``y_end``/``marks_band``/``page_*`` are in DI units (inches for
    PDFs, pixels for image uploads). ``px_*`` is the raster size. Scaling by
    the ratio makes the math unit-agnostic.
    """
    if page_width <= 0 or page_height <= 0 or px_width <= 0 or px_height <= 0:
        return 0, 0, max(1, px_width), max(1, px_height)
    scale_x = px_width / page_width
    scale_y = px_height / page_height
    # CROP_MARGIN_IN inches on an 11in page ~= margin fraction of page height.
    margin = (CROP_MARGIN_IN / 11.0) * page_height
    top = max(0.0, (y_start - margin) * scale_y)
    bottom = min(float(px_height), (y_end + margin) * scale_y)
    left = 0.0
    right = float(px_width)
    if marks_band is not None:
        right = min(right, marks_band[0] * scale_x)
    if bottom <= top:
        bottom = top + 1
    if right <= left:
        right = left + 1
    return int(left), int(top), int(right), int(bottom)


def crop_page_region_png(
    png_bytes: bytes,
    box_px: tuple[int, int, int, int],
) -> bytes:
    """Crop a page PNG to a pixel box. Blank crops are kept (unlike figure crops)."""
    from PIL import Image

    left, top, right, bottom = box_px
    image = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    cropped = image.crop(
        (
            max(0, left),
            max(0, top),
            min(image.width, right),
            min(image.height, bottom),
        )
    )
    buf = io.BytesIO()
    cropped.save(buf, format="PNG")
    return buf.getvalue()


def _empty_transcription(reason: str) -> QuestionTranscription:
    return QuestionTranscription(
        stem="",
        confidence=0.0,
        validationIssues=[reason],
    )


def build_transcribe_prompt(
    expected_number: int | None = None,
    subject: str | None = None,
) -> str:
    template = prompts_for(subject).question_transcribe
    if expected_number is None:
        return template
    return (
        f"This crop should contain question {expected_number}. "
        f"Transcribe ONLY question {expected_number}.\n\n"
        + template
    )


def transcription_has_content(transcription: QuestionTranscription) -> bool:
    if (transcription.stem or "").strip():
        return True
    if transcription.orBranches:
        return True
    if transcription.subParts:
        return True
    if (transcription.passage or "").strip():
        return True
    if transcription.options:
        return True
    return False


_PLAIN_OPTION_KEYS = frozenset({"A", "B", "C", "D"})


def transcription_quality_issues(transcription: QuestionTranscription) -> list[str]:
    """Structural red flags that warrant a retry (model disobeyed the contract)."""
    issues: list[str] = []
    if not transcription_has_content(transcription):
        issues.append("empty transcription")
    if transcription.orBranches and all(
        not (branch.text or "").strip() for branch in transcription.orBranches
    ):
        issues.append("all orBranches texts empty")
    for branch in transcription.orBranches or []:
        for part in branch.subParts or []:
            stripped = part.strip()
            if stripped.startswith("{") or stripped == ":{":
                issues.append("orBranches subParts contain JSON/garbage")
                break
        else:
            continue
        break
    bad_keys = [
        option.key
        for option in (transcription.options or [])
        if option.key.strip().strip("()").upper() not in _PLAIN_OPTION_KEYS
    ]
    if bad_keys:
        issues.append(f"non-A-D option keys: {bad_keys[:4]}")
    if any("invalid json" in (issue or "").lower() for issue in transcription.validationIssues):
        issues.append("model reported invalid JSON")
    if transcription.orBranches and transcription.subParts:
        issues.append("orBranches combined with subParts")
    return issues


async def transcribe_one(
    images: list[dict[str, str]],
    *,
    expected_number: int | None = None,
    structured_fn=structured,
    subject: str | None = None,
) -> QuestionTranscription:
    last_error: Exception | None = None
    last_result: QuestionTranscription | None = None
    prompt = build_transcribe_prompt(expected_number, subject=subject)
    for attempt in range(1, TRANSCRIBE_ATTEMPTS + 1):
        try:
            result = await structured_fn(
                prompt,
                QuestionTranscription,
                images=images,
            )
            problems = transcription_quality_issues(result)
            if problems and attempt < TRANSCRIBE_ATTEMPTS:
                logger.warning(
                    "transcribe attempt %s low quality (%s), retrying",
                    attempt,
                    problems,
                )
                last_result = result
                continue
            if problems:
                result.validationIssues.extend(
                    f"Transcription quality: {problem} — verify against the paper"
                    for problem in problems
                )
            return result
        except httpx.RequestError as exc:
            last_error = exc
            logger.warning("transcribe attempt %s failed: %s", attempt, exc)
            continue
        except Exception as exc:
            last_error = exc
            logger.warning("transcribe attempt %s failed: %s", attempt, exc)
            break
    if last_result is not None:
        leftover = transcription_quality_issues(last_result)
        last_result.validationIssues.extend(
            f"Transcription quality: {problem} — verify against the paper"
            for problem in leftover
        )
        return last_result
    return _empty_transcription(
        "transcription failed"
        if last_error is None
        else f"transcription failed: {last_error}"
    )


async def transcribe_segments(
    jobs: list[tuple[Segment, list[dict[str, str]]]],
    *,
    structured_fn=structured,
    concurrency: int | None = None,
    subject: str | None = None,
) -> list[QuestionTranscription]:
    limit = concurrency or TRANSCRIBE_CONCURRENCY
    semaphore = asyncio.Semaphore(limit)

    async def _run(segment: Segment, images: list[dict[str, str]]) -> QuestionTranscription:
        if not images:
            logger.warning(
                "No crop image for question %s — skipping vision transcription",
                segment.number,
            )
            return _empty_transcription("no crop image available")
        async with semaphore:
            try:
                return await transcribe_one(
                    images,
                    expected_number=segment.number,
                    structured_fn=structured_fn,
                    subject=subject,
                )
            except Exception as exc:
                logger.exception("transcribe task crashed")
                return _empty_transcription(f"transcription failed: {exc}")

    return list(
        await asyncio.gather(*(_run(segment, images) for segment, images in jobs))
    )
