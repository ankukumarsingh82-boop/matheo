"""layout-v2 extract: segment → transcribe → geometric figure bind."""

from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
import time
from collections.abc import AsyncIterator, Callable, Sequence
from pathlib import Path

from app.azure_layout import LayoutDocumentResult, layout_configured
from app.figure_binding_v2 import bind_figures, recrop_bound_figure
from app.figure_recovery import render_pdf_page_png
from app.layout_pipeline import (
    _attach_figure,
    _figure_to_asset,
    linearize_layout_document,
    strip_fig_tokens_for_display,
)
from app.marks_column import cross_check_marks, extract_marks, learn_marks_band
from app.ocr import MAX_FILES
from app.or_choice import detect_or_branches
from app.pdf_utils import split_pdf_into_pages
from app.question_setup_pipeline import (
    _emit,
    run_extract_questions_stream_v1,
    run_layout_pages,
)
from app.question_transcribe import (
    QuestionTranscription,
    TranscribeBranch,
    TranscribeSubPart,
    crop_box_px,
    crop_page_region_png,
    transcribe_one,
    transcribe_segments,
    transcription_has_content,
)
from app.schemas import (
    ErrorEvent,
    ExtractedOption,
    ExtractedQuestion,
    ExtractedSubQuestion,
    OcrAggregate,
    OrBranch,
    QuestionSetupResult,
    QuestionSetupResultEvent,
    StageEvent,
    UploadFileMeta,
)
from app.segmenter import Segment, segment_document
from app.stream_utils import heartbeat_while
from app.utils import ensure_top_level_question_coverage, inventoried_parent_numbers

logger = logging.getLogger(__name__)


_LEADING_NUMBER_RE_TEMPLATE = (
    r"^\s*(?:Q(?:uestion)?\s*)?{number}(?:\s*[.)\:]|\s+\([^)]+\))\s*"
)
_COMPOUND_OPTION_KEY_RE = re.compile(
    r"^\(?(?P<roman>[ivx]+)\)?[\s_\-.]*(?:\(?(?P<sub>[ab])\)?[\s_\-.]*)?\(?(?P<opt>[abcd])\)?$"
)
_PLAIN_OPTION_KEYS = frozenset({"A", "B", "C", "D"})


def _printable_branch_label(label: str | None, index: int) -> str:
    cleaned = (label or "").strip()
    if not cleaned or re.search(r"alternative", cleaned, re.I):
        return "A" if index == 0 else "B"
    return cleaned


def _is_plain_option_key(key: str) -> bool:
    return key.strip().strip("()").upper() in _PLAIN_OPTION_KEYS


def _parse_compound_option_key(key: str) -> tuple[str, str | None, str] | None:
    match = _COMPOUND_OPTION_KEY_RE.match(key.strip().lower())
    if match is None:
        return None
    roman = match.group("roman").lower()
    sub_raw = match.group("sub")
    sub = sub_raw.lower() if sub_raw else None
    opt = match.group("opt").upper()
    if opt not in _PLAIN_OPTION_KEYS:
        return None
    return roman, sub, opt


def _repair_branch(branch: TranscribeBranch) -> TranscribeBranch:
    if (branch.text or "").strip():
        return branch
    lines: list[str] = []
    for part in branch.subParts or []:
        stripped = part.strip()
        if stripped.startswith("{"):
            try:
                obj = json.loads(stripped)
                label = str(obj.get("label") or "").strip()
                text = str(obj.get("text") or "").strip()
                if text:
                    lines.append(f"{label} {text}".strip())
                    continue
            except (ValueError, TypeError, AttributeError):
                pass
        if stripped:
            lines.append(stripped)
    if lines:
        return branch.model_copy(update={"text": "\n".join(lines), "subParts": []})
    return branch


def _subpart_roman(label: str | None) -> str:
    return (label or "").strip().strip("()").lower()


def _inline_flattened_options(transcription: QuestionTranscription) -> QuestionTranscription:
    options = [option for option in (transcription.options or []) if option.text.strip()]
    if not options:
        return transcription
    if all(_is_plain_option_key(option.key) for option in options):
        return transcription
    issues = list(transcription.validationIssues)
    drop_message = (
        f"Dropped {len(options)} malformed option entries — "
        "options are inside each sub-question, verify"
    )
    if not transcription.subParts:
        return transcription.model_copy(
            update={"options": None, "validationIssues": issues + [drop_message]}
        )
    parsed: list[tuple[str, str | None, str, str]] = []
    for option in options:
        key_parts = _parse_compound_option_key(option.key)
        if key_parts is None:
            return transcription.model_copy(
                update={"options": None, "validationIssues": issues + [drop_message]}
            )
        roman, sub, opt = key_parts
        parsed.append((roman, sub, opt, option.text.strip()))

    grouped: dict[tuple[str, str | None], list[tuple[str, str]]] = {}
    for roman, sub, opt, text in parsed:
        grouped.setdefault((roman, sub), []).append((opt, text))

    new_parts = []
    for part in transcription.subParts:
        roman = _subpart_roman(part.label)
        extra_lines: list[str] = []
        for opt, text in grouped.get((roman, None), []):
            extra_lines.append(f"({opt}) {text}")
        a_group = grouped.get((roman, "a"), [])
        b_group = grouped.get((roman, "b"), [])
        if a_group:
            extra_lines.append("For (a):")
            extra_lines.extend(f"({opt}) {text}" for opt, text in a_group)
        if b_group:
            extra_lines.append("For (b):")
            extra_lines.extend(f"({opt}) {text}" for opt, text in b_group)
        new_text = part.text
        if extra_lines:
            new_text = f"{part.text.rstrip()}\n" + "\n".join(extra_lines)
        new_parts.append(part.model_copy(update={"text": new_text}))
    issues.append(
        "Flattened sub-question options were inlined into subParts — verify"
    )
    return transcription.model_copy(
        update={
            "subParts": new_parts,
            "options": None,
            "validationIssues": issues,
        }
    )


def _fold_lifted_internal_choice(transcription: QuestionTranscription) -> QuestionTranscription:
    """Recover a case-study (i)(a)/OR/(i)(b) that was lifted into top-level orBranches."""
    if not transcription.orBranches or not transcription.subParts:
        return transcription
    first_roman = _subpart_roman(transcription.subParts[0].label)
    if first_roman not in {"ii", "2"}:
        return transcription
    repaired = [_repair_branch(branch) for branch in transcription.orBranches]
    if len(repaired) != 2 or not any((branch.text or "").strip() for branch in repaired):
        return transcription
    body = "\nOR\n".join(
        f"({_printable_branch_label(branch.label, index)}) {branch.text}".strip()
        for index, branch in enumerate(repaired)
    )
    passage = (transcription.passage or "").strip() or (transcription.stem or "").strip()
    issues = list(transcription.validationIssues)
    issues.append(
        "Internal-choice subpart was reconstructed from top-level orBranches — verify"
    )
    return transcription.model_copy(
        update={
            "passage": passage or transcription.passage,
            "stem": "",
            "orBranches": None,
            "options": None,
            "questionType": "case_study",
            "subParts": [TranscribeSubPart(label="(i)", text=body), *transcription.subParts],
            "validationIssues": issues,
        }
    )


def _segment_ocr_stem(segment: Segment) -> str:
    """Join the segment's DI OCR lines into a fallback stem.

    Used only when vision transcription returned no content. Strips the
    printed question number so the editor does not show it twice.
    """
    text = " ".join(
        str(line.get("content") or "").strip()
        for line in segment.lines
        if str(line.get("content") or "").strip()
    ).strip()
    if not text:
        return ""
    text = re.sub(
        _LEADING_NUMBER_RE_TEMPLATE.format(number=segment.number),
        "",
        text,
        count=1,
    )
    return text.strip()


def should_fallback_to_v1(segments: list[Segment]) -> bool:
    if not segments:
        return True
    max_printed = max(segment.number for segment in segments)
    if max_printed <= 0:
        return True
    return len(segments) < 0.6 * max_printed


def transcription_to_question(
    segment: Segment,
    transcription: QuestionTranscription,
    *,
    marks: int | None,
    extra_issues: list[str],
) -> ExtractedQuestion:
    transcription = _fold_lifted_internal_choice(_inline_flattened_options(transcription))
    issues = list(transcription.validationIssues) + list(extra_issues)
    if segment.flagged:
        issues.append("Recovered missing question number from a gap in printed anchors")
    stem = strip_fig_tokens_for_display(transcription.stem or "")
    if transcription.tablesMarkdown:
        tables = "\n".join(
            f"\n[TABLE]\n{block.strip()}\n[/TABLE]"
            for block in transcription.tablesMarkdown
            if block and block.strip()
        )
        if tables:
            stem = f"{stem}\n{tables}".strip()
    passage = (
        strip_fig_tokens_for_display(transcription.passage)
        if transcription.passage
        else None
    )
    or_branches = None
    repaired_branches = [_repair_branch(branch) for branch in (transcription.orBranches or [])]
    if repaired_branches and len(repaired_branches) == 2:
        or_branches = [
            OrBranch(
                label=_printable_branch_label(branch.label, index),
                text=strip_fig_tokens_for_display(branch.text),
                subParts=list(branch.subParts or []),
            )
            for index, branch in enumerate(repaired_branches)
        ]
    else:
        detected = detect_or_branches(stem)
        if detected and len(detected) == 2:
            or_branches = detected

    options = None
    if transcription.options:
        options = [
            ExtractedOption(key=option.key, text=strip_fig_tokens_for_display(option.text))
            for option in transcription.options
            if option.text.strip()
        ] or None

    sub_questions = None
    if transcription.subParts:
        sub_questions = [
            ExtractedSubQuestion(
                body=strip_fig_tokens_for_display(part.text),
                questionNumber=part.label,
                marks=part.marks,
            )
            for part in transcription.subParts
            if part.text.strip()
        ] or None

    question_type = transcription.questionType
    if or_branches and question_type == "mcq":
        question_type = "short_answer"
    if sub_questions and len(sub_questions) >= 2 and question_type == "mcq":
        question_type = "case_study"

    if not stem.strip():
        empty_choice = False
        if or_branches:
            if any((branch.text or "").strip() for branch in or_branches):
                stem = "\nOR\n".join(
                    f"({branch.label}) {branch.text}".strip() for branch in or_branches
                )
            else:
                or_branches = None
                empty_choice = True
        if not stem.strip() and sub_questions:
            has_passage = bool((passage or "").strip())
            if not (question_type == "case_study" and has_passage):
                stem = "\n".join(
                    f"({part.questionNumber}) {part.body}".strip()
                    if part.questionNumber
                    else part.body
                    for part in sub_questions
                )
        if not stem.strip() and not passage and not options:
            ocr_stem = _segment_ocr_stem(segment)
            if ocr_stem:
                stem = ocr_stem
                if empty_choice:
                    issues.append(
                        "Internal-choice text could not be transcribed — recovered from layout OCR"
                    )
                else:
                    issues.append(
                        "Stem recovered from layout OCR — verify against the paper"
                    )

    return ExtractedQuestion(
        questionNumber=str(segment.number),
        originalQuestionNumber=str(segment.number),
        questionLabel=f"Q{segment.number}",
        question=stem,
        passage=passage,
        confidence=transcription.confidence,
        validationIssues=issues,
        orBranches=or_branches,
        hasInternalChoice=bool(or_branches),
        questionType=question_type,
        marks=marks,
        options=options,
        subQuestions=sub_questions,
    )


def _apply_printed_number_reconciliation(
    segments: list[Segment],
    transcriptions: list[QuestionTranscription],
    questions: list[ExtractedQuestion],
) -> None:
    """Relabel only when printedNumber fills an unclaimed hole; otherwise flag."""
    segment_numbers = {segment.number for segment in segments}
    for index, segment in enumerate(segments):
        if index >= len(transcriptions) or index >= len(questions):
            break
        printed = transcriptions[index].printedNumber
        if printed is None or printed == segment.number:
            continue
        claimed_by_other_segment = any(
            other.number == printed for j, other in enumerate(segments) if j != index
        )
        claimed_by_other_print = any(
            j != index and transcriptions[j].printedNumber == printed
            for j in range(len(transcriptions))
        )
        if printed not in segment_numbers and not claimed_by_other_segment and not claimed_by_other_print:
            questions[index].originalQuestionNumber = str(printed)
            questions[index].questionLabel = f"Q{printed}"
            continue
        owner_agrees = any(
            j != index
            and segments[j].number == printed
            and transcriptions[j].printedNumber in (None, printed)
            for j in range(len(segments))
        )
        if owner_agrees:
            questions[index].question = (
                f"Question {segment.number} could not be extracted from the paper — "
                "please add it manually."
            )
            questions[index].passage = None
            questions[index].options = None
            questions[index].orBranches = None
            questions[index].subQuestions = None
            questions[index].hasInternalChoice = False
            questions[index].confidence = 0.1
            questions[index].validationIssues.append(
                f"Duplicate content detected: this crop actually shows question {printed}. "
                "Original content removed — add the real question manually."
            )
            continue
        questions[index].validationIssues.append(
            f"Transcription reports printed number {printed} but segment "
            f"anchor says {segment.number} — verify numbering"
        )


def assemble_questions_v2(
    segments: list[Segment],
    transcriptions: list[QuestionTranscription],
    *,
    marks_by_number: dict[int, int | None] | None = None,
    issues_by_number: dict[int, list[str]] | None = None,
) -> list[ExtractedQuestion]:
    marks_by_number = marks_by_number or {}
    issues_by_number = issues_by_number or {}
    questions: list[ExtractedQuestion] = []
    for index, segment in enumerate(segments):
        transcription = (
            transcriptions[index]
            if index < len(transcriptions)
            else QuestionTranscription(
                stem="",
                confidence=0.0,
                validationIssues=["transcription failed"],
            )
        )
        questions.append(
            transcription_to_question(
                segment,
                transcription,
                marks=marks_by_number.get(segment.number),
                extra_issues=issues_by_number.get(segment.number, []),
            )
        )
    _apply_printed_number_reconciliation(segments, transcriptions, questions)
    for index, item in enumerate(questions, start=1):
        item.questionNumber = str(index)
        item.questionLabel = f"Q{index}"
    return questions


def _layout_coverage_text(layout_doc: LayoutDocumentResult | None) -> str:
    if layout_doc is None:
        return ""

    def _join_page_text() -> str:
        page_texts = [
            (page.text or "").strip()
            for page in (layout_doc.pages or [])
            if (page.text or "").strip()
        ]
        if page_texts:
            return "\n".join(page_texts)
        line_texts: list[str] = []
        for page in layout_doc.pages or []:
            for line in page.lines or []:
                content = str(line.get("content") or "").strip()
                if content:
                    line_texts.append(content)
        return "\n".join(line_texts)

    linearized = linearize_layout_document(layout_doc).text.strip()
    if linearized and inventoried_parent_numbers(linearized):
        return linearized
    page_text = _join_page_text()
    if page_text:
        return page_text
    return linearized


def apply_layout_coverage(
    questions: list[ExtractedQuestion],
    layout_doc: LayoutDocumentResult | None,
    *,
    extra_text: str = "",
) -> list[ExtractedQuestion]:
    """Recover missing printed numbers from linearized layout / OCR text."""
    layout_text = _layout_coverage_text(layout_doc)
    ocr_text = extra_text.strip() or layout_text
    if not ocr_text and not layout_text:
        return questions
    recovered = ensure_top_level_question_coverage(
        ocr_text,
        questions,
        layout_text=layout_text or None,
    )
    if len(recovered) > len(questions):
        logger.info(
            "layout-v2 coverage recovered %s missing question(s)",
            len(recovered) - len(questions),
        )
    recovered.sort(
        key=lambda item: int(item.originalQuestionNumber or item.questionNumber or 0)
    )
    for index, item in enumerate(recovered, start=1):
        item.questionNumber = str(index)
        item.questionLabel = f"Q{index}"
    return recovered


def missing_neighbour_number(
    segment: Segment,
    claimed: set[int],
) -> int | None:
    preferred = segment.number + 1
    if preferred not in claimed:
        return preferred
    return None


def copy_segment_as(segment: Segment, number: int, *, flagged: bool = True) -> Segment:
    return Segment(
        number=number,
        page_start=segment.page_start,
        page_end=segment.page_end,
        y_start=segment.y_start,
        y_end=segment.y_end,
        content_start=segment.content_start,
        content_end=segment.content_end,
        lines=list(segment.lines),
        flagged=flagged,
        page_height=segment.page_height,
        page_width=segment.page_width,
    )


async def recover_swallowed_questions(
    jobs: list[tuple[Segment, list[dict[str, str]]]],
    segments: list[Segment],
    transcriptions: list[QuestionTranscription],
    *,
    transcribe_one_fn: Callable = transcribe_one,
    subject: str | None = None,
) -> tuple[list[Segment], list[QuestionTranscription]]:
    """Re-transcribe a crop that contains two question starts, at most once per segment."""
    claimed = {segment.number for segment in segments}
    claimed.update(
        transcription.printedNumber
        for transcription in transcriptions
        if transcription.printedNumber
    )
    max_segment_number = max((segment.number for segment in segments), default=0)
    extra_segments: list[Segment] = []
    extra_transcriptions: list[QuestionTranscription] = []
    for index, segment in enumerate(segments):
        if index >= len(transcriptions):
            break
        transcription = transcriptions[index]
        if not transcription.containsOtherQuestionStart:
            continue
        missing = missing_neighbour_number(segment, claimed)
        if missing is None:
            continue
        if missing > max_segment_number:
            continue
        images = jobs[index][1] if index < len(jobs) else []
        if not images:
            continue
        retry = await transcribe_one_fn(
            images, expected_number=missing, subject=subject
        )
        if not transcription_has_content(retry):
            continue
        if retry.printedNumber != missing:
            logger.info(
                "recovery for %s discarded: crop shows printed number %s",
                missing,
                retry.printedNumber,
            )
            continue
        extra = copy_segment_as(segment, missing, flagged=True)
        retry.validationIssues.append(
            "Recovered from a crop that contained two questions — verify"
        )
        extra_transcriptions.append(retry)
        extra_segments.append(extra)
        claimed.add(missing)
        if retry.printedNumber:
            claimed.add(retry.printedNumber)

    if not extra_segments:
        return segments, transcriptions

    merged = list(zip(segments, transcriptions)) + list(
        zip(extra_segments, extra_transcriptions)
    )
    merged.sort(key=lambda pair: pair[0].number)
    return [pair[0] for pair in merged], [pair[1] for pair in merged]


def _dump_debug_artifacts(
    segments: list[Segment],
    transcriptions: list[QuestionTranscription],
    questions: list[ExtractedQuestion],
    marks_by_number: dict[int, int | None],
    layout_doc: LayoutDocumentResult | None = None,
) -> None:
    debug_dir = (os.getenv("EXTRACT_V2_DEBUG_DIR") or "").strip()
    if not debug_dir:
        if os.getenv("PYTEST_CURRENT_TEST"):
            return
        debug_dir = str(Path(__file__).resolve().parent.parent / "artifacts" / "extract-debug")
    try:
        out = Path(debug_dir) / time.strftime("%Y%m%d-%H%M%S")
        out.mkdir(parents=True, exist_ok=True)
        (out / "segments.json").write_text(
            json.dumps(
                [
                    {
                        "number": segment.number,
                        "page_start": segment.page_start,
                        "page_end": segment.page_end,
                        "y_start": segment.y_start,
                        "y_end": segment.y_end,
                        "flagged": segment.flagged,
                        "line_count": len(segment.lines),
                        "preview": " ".join(
                            str(line.get("content") or "")
                            for line in segment.lines[:8]
                        )[:500],
                    }
                    for segment in segments
                ],
                indent=2,
                default=str,
            )
        )
        (out / "transcriptions.json").write_text(
            json.dumps(
                [item.model_dump() for item in transcriptions],
                indent=2,
                default=str,
            )
        )
        (out / "questions.json").write_text(
            json.dumps(
                [
                    item.model_dump(exclude={"referenceImages", "diagrams"})
                    for item in questions
                ],
                indent=2,
                default=str,
            )
        )
        (out / "marks.json").write_text(
            json.dumps({str(key): value for key, value in marks_by_number.items()}, indent=2)
        )
        if layout_doc is not None:
            (out / "di_pages.json").write_text(
                json.dumps(
                    [
                        {
                            "page": page.page,
                            "width": page.width,
                            "height": page.height,
                            "unit": page.unit,
                            "lines": page.lines,
                            "words": page.words,
                        }
                        for page in layout_doc.pages
                    ],
                    indent=2,
                    default=str,
                )
            )
    except Exception:
        logger.exception("debug artifact dump failed")


def _raster_page(
    page_files: Sequence[UploadFileMeta], page_number: int
) -> tuple[bytes, int, int] | None:
    if page_number < 1 or page_number > len(page_files):
        return None
    file = page_files[page_number - 1]
    if file.content_type == "application/pdf":
        try:
            return render_pdf_page_png(file.data, dpi=150)
        except Exception as exc:
            logger.warning("Could not rasterize page %s: %s", page_number, exc)
            return None
    # Image upload (photo/scan): the bytes ARE the raster. Re-encode to PNG.
    try:
        from PIL import Image

        image = Image.open(io.BytesIO(file.data)).convert("RGB")
        buf = io.BytesIO()
        image.save(buf, format="PNG")
        return buf.getvalue(), image.width, image.height
    except Exception as exc:
        logger.warning("Could not decode image page %s: %s", page_number, exc)
        return None


def build_transcribe_jobs(
    segments: list[Segment],
    page_files: Sequence[UploadFileMeta],
    marks_band: tuple[float, float] | None,
    *,
    raster_fn=_raster_page,
    page_dims: dict[int, tuple[float, float]] | None = None,
) -> tuple[list[tuple[Segment, list[dict[str, str]]]], dict[int, tuple[bytes, int, int]]]:
    """page_dims maps page number -> (DI width, DI height). Falls back to the
    segment's anchor-page dims when a page is missing (uniform-page PDFs)."""
    jobs: list[tuple[Segment, list[dict[str, str]]]] = []
    page_pngs: dict[int, tuple[bytes, int, int]] = {}
    for segment in segments:
        images: list[dict[str, str]] = []
        for page_number in range(segment.page_start, segment.page_end + 1):
            if page_number not in page_pngs:
                raster = raster_fn(page_files, page_number)
                if raster:
                    page_pngs[page_number] = raster
            raster = page_pngs.get(page_number)
            if not raster:
                continue
            png_bytes, px_w, px_h = raster
            dims = (page_dims or {}).get(page_number)
            page_width = dims[0] if dims else segment.page_width
            page_height = dims[1] if dims else segment.page_height
            box = crop_box_px(
                y_start=segment.y_start if page_number == segment.page_start else 0.0,
                y_end=segment.y_end if page_number == segment.page_end else page_height,
                page_width=page_width,
                page_height=page_height,
                px_width=px_w,
                px_height=px_h,
                marks_band=marks_band,
            )
            cropped = crop_page_region_png(png_bytes, box)
            images.append(
                {
                    "mimeType": "image/png",
                    "dataBase64": base64.b64encode(cropped).decode("ascii"),
                    "label": f"Q{segment.number} p{page_number}",
                }
            )
        jobs.append((segment, images))
    return jobs, page_pngs


async def run_extract_questions_stream_v2(
    question_paper_files: Sequence[UploadFileMeta],
    subject: str | None = None,
) -> AsyncIterator[str]:
    try:
        if not layout_configured():
            raise RuntimeError(
                "Layout-first extract requires Azure Document Intelligence. "
                "Set AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT and AZURE_DOCUMENT_INTELLIGENCE_KEY."
            )

        yield _emit(StageEvent(node="split_pages", stage="Preparing pages…"))
        page_files: list[UploadFileMeta] = []
        for upload in question_paper_files:
            page_files.extend(split_pdf_into_pages(upload))
        if len(page_files) > MAX_FILES:
            raise ValueError(
                f"PDF has {len(page_files)} pages; maximum {MAX_FILES} pages allowed per upload. "
                "Split the document or upload fewer pages."
            )

        yield _emit(
            StageEvent(
                node="layout_detect",
                stage="Detecting layout (text, tables, figures)…",
            )
        )
        layout_doc = None
        async for item in heartbeat_while(
            run_layout_pages(page_files),
            message="Detecting layout…",
        ):
            if isinstance(item, str):
                yield item
            else:
                layout_doc = item
        if layout_doc is None:
            raise RuntimeError("Layout detection returned no document")

        yield _emit(StageEvent(node="segment", stage="Anchoring questions from layout…"))
        segments, sections = segment_document(layout_doc)
        if should_fallback_to_v1(segments):
            logger.warning(
                "layout-v2 falling back to layout-v1 (segments=%s)",
                len(segments),
            )
            async for line in run_extract_questions_stream_v1(
                question_paper_files, subject=subject
            ):
                yield line
            return

        marks_band = learn_marks_band(layout_doc.pages)
        marks_by_number: dict[int, int | None] = {}
        issues_by_number: dict[int, list[str]] = {}
        for segment in segments:
            marks, excluded = extract_marks(segment, marks_band)
            marks_by_number[segment.number] = marks
            issues_by_number.setdefault(segment.number, []).extend(
                cross_check_marks(marks, sections, segment.number)
            )
            for line in excluded:
                if line in segment.lines:
                    segment.lines.remove(line)

        yield _emit(StageEvent(node="transcribe", stage="Transcribing each question…"))
        page_dims = {
            page.page: (float(page.width or 0), float(page.height or 0))
            for page in layout_doc.pages
            if (page.width or 0) > 0 and (page.height or 0) > 0
        }
        jobs, page_pngs = build_transcribe_jobs(
            segments, page_files, marks_band, page_dims=page_dims
        )
        transcriptions: list[QuestionTranscription] = []
        async for item in heartbeat_while(
            transcribe_segments(jobs, subject=subject),
            message="Transcribing questions…",
        ):
            if isinstance(item, str):
                yield item
            else:
                transcriptions = item

        segments, transcriptions = await recover_swallowed_questions(
            jobs, segments, transcriptions, subject=subject
        )

        yield _emit(StageEvent(node="bind_figures", stage="Attaching figure crops to questions…"))
        bound = bind_figures(segments, layout_doc.figures)
        questions = assemble_questions_v2(
            segments,
            transcriptions,
            marks_by_number=marks_by_number,
            issues_by_number=issues_by_number,
        )
        _dump_debug_artifacts(
            segments, transcriptions, questions, marks_by_number, layout_doc=layout_doc
        )
        for segment, question in zip(segments, questions):
            for figure in bound.get(segment.number, []):
                raster = page_pngs.get(figure.page)
                if raster:
                    recrop_bound_figure(
                        figure,
                        segment,
                        raster[0],
                        marks_band=marks_band,
                    )
                note = (
                    "Figure auto-attached to gap-recovered question — confirm in review"
                    if segment.flagged
                    else None
                )
                _attach_figure(question, f"FIG_{figure.id}", figure, note=note)

        questions.sort(
            key=lambda item: int(item.originalQuestionNumber or item.questionNumber or 0)
        )
        questions = apply_layout_coverage(questions, layout_doc)

        page_assets = [
            _figure_to_asset(f"FIG_{figure.id or index}", figure, index)
            for index, figure in enumerate(layout_doc.figures, start=1)
        ]

        result = QuestionSetupResult(
            questions=questions,
            questionPaperOcr=OcrAggregate(text="", confidence=None),
            pageAssets=page_assets,
            extractionPipeline="layout-v2",
        )
        yield _emit(QuestionSetupResultEvent(data=result))
    except Exception as exc:
        logger.exception("extract pipeline v2 failed")
        message = str(exc).strip() or type(exc).__name__
        yield _emit(ErrorEvent(message=message))
