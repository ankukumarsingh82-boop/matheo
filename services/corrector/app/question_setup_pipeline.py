"""Layout-first question paper extract pipeline."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
from collections.abc import AsyncIterator, Sequence

from app.azure_layout import LayoutDocumentResult, LayoutPageResult, analyze_layout, layout_configured
from app.layout_pipeline import (
    bind_figures_to_questions,
    linearize_layout_document,
    strip_fig_tokens_for_display,
)
from app.ocr import MAX_FILES, ocr_files
from app.pdf_utils import split_pdf_into_pages
from app.question_extractor import extract_questions
from app.schemas import (
    ErrorEvent,
    OcrAggregate,
    QuestionSetupResult,
    QuestionSetupResultEvent,
    StageEvent,
    UploadFileMeta,
)
from app.stream_utils import heartbeat_while

logger = logging.getLogger(__name__)

FIG_PLACEHOLDER_RE = re.compile(r"\[FIG\]", re.IGNORECASE)

# How many pages to send to Azure Document Intelligence at once.
LAYOUT_CONCURRENCY = max(1, int(os.getenv("LAYOUT_CONCURRENCY", "3")))


async def run_layout_pages(page_files: Sequence[UploadFileMeta]) -> LayoutDocumentResult:
    """Analyze every page with DI concurrently, keeping page order stable."""
    semaphore = asyncio.Semaphore(LAYOUT_CONCURRENCY)

    async def _one(page: UploadFileMeta) -> LayoutDocumentResult:
        async with semaphore:
            return await analyze_layout(
                page.data,
                content_type=page.content_type,
                filename=page.filename,
            )

    # gather() preserves input order: results[i] is page i+1.
    results = await asyncio.gather(*(_one(page) for page in page_files))

    merged_content_parts: list[str] = []
    all_figures = []
    all_tables = []
    merged_pages: list[LayoutPageResult] = []
    for page_index, result in enumerate(results, start=1):
        if result.content:
            merged_content_parts.append(result.content)
        for fig in result.figures:
            # Per-page PDFs always report DI pageNumber=1 — remap to real order.
            fig.page = page_index
            all_figures.append(fig)
        for table in result.tables:
            table.page = page_index
            all_tables.append(table)
        if result.pages:
            page = result.pages[0]
            page.page = page_index
            merged_pages.append(page)
        else:
            merged_pages.append(
                LayoutPageResult(
                    page=page_index,
                    width=0,
                    height=0,
                    text=result.content or "",
                    figures=[fig for fig in result.figures],
                    tables=[table for table in result.tables],
                )
            )
    for index, fig in enumerate(all_figures, start=1):
        fig.id = str(index)
    return LayoutDocumentResult(
        pages=merged_pages,
        content="\n\n".join(merged_content_parts),
        figures=all_figures,
        tables=all_tables,
    )


def _strip_fig_tokens_from_questions(questions) -> None:
    """Drop machine [FIG_n] tokens from student-facing fields after binding."""
    for question in questions:
        question.question = strip_fig_tokens_for_display(question.question)
        if question.passage:
            question.passage = strip_fig_tokens_for_display(question.passage)
        if question.orBranches:
            for branch in question.orBranches:
                branch.text = strip_fig_tokens_for_display(branch.text)


def _emit(event) -> str:
    return json.dumps(event.model_dump(), ensure_ascii=False) + "\n"


def _renumber_fig_placeholders(text: str) -> str:
    """Turn sequential [FIG] into [FIG_1], [FIG_2], …"""
    counter = 0

    def _repl(_match: re.Match[str]) -> str:
        nonlocal counter
        counter += 1
        return f"[FIG_{counter}]"

    return FIG_PLACEHOLDER_RE.sub(_repl, text)


def _inject_fig_tokens_near_labels(text: str, token_to_label: dict[str, str]) -> str:
    """Ensure each recovered Fig. label in text carries its [FIG_n] token."""
    body = text or ""
    for token, label in token_to_label.items():
        marker = f"[{token}]"
        if marker in body:
            continue
        number = label.split(" ", 1)[-1]
        pattern = re.compile(rf"(Fig(?:ure)?\.?\s*{re.escape(number)})", re.IGNORECASE)
        if pattern.search(body):
            body = pattern.sub(rf"\1 {marker}", body, count=1)
    return body


def _merge_layout_and_ocr(
    layout_text: str,
    ocr_text: str,
    *,
    token_to_label: dict[str, str] | None = None,
) -> str:
    """Prefer OCR for math fidelity; keep [FIG_n] tokens next to Fig. labels."""
    layout_text = (layout_text or "").strip()
    ocr_text = _renumber_fig_placeholders((ocr_text or "").strip())
    token_to_label = token_to_label or {}

    if not layout_text:
        return _inject_fig_tokens_near_labels(ocr_text, token_to_label)
    if not ocr_text:
        return layout_text

    merged = ocr_text if ocr_text else layout_text
    merged = _inject_fig_tokens_near_labels(merged, token_to_label)

    # If some tokens never landed near a label, append leftovers once.
    missing = [f"[{token}]" for token in token_to_label if f"[{token}]" not in merged]
    if missing:
        merged = (merged + "\n\n" + "\n".join(missing)).strip()
    return merged


async def run_extract_questions_stream(
    question_paper_files: Sequence[UploadFileMeta],
    subject: str | None = None,
) -> AsyncIterator[str]:
    pipeline = (os.getenv("EXTRACT_PIPELINE") or "layout-v1").strip().lower()
    if pipeline == "layout-v2":
        from app.extract_v2 import run_extract_questions_stream_v2

        async for line in run_extract_questions_stream_v2(
            question_paper_files, subject=subject
        ):
            yield line
        return
    async for line in run_extract_questions_stream_v1(
        question_paper_files, subject=subject
    ):
        yield line


async def run_extract_questions_stream_v1(
    question_paper_files: Sequence[UploadFileMeta],
    subject: str | None = None,
) -> AsyncIterator[str]:
    try:
        if not layout_configured():
            raise RuntimeError(
                "Layout-first extract requires Azure Document Intelligence. "
                "Set AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT and AZURE_DOCUMENT_INTELLIGENCE_KEY."
            )

        yield _emit(
            StageEvent(
                node="split_pages",
                stage="Preparing pages…",
            )
        )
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

        async for item in heartbeat_while(
            run_layout_pages(page_files),
            message="Detecting layout…",
        ):
            if isinstance(item, str):
                yield item
            else:
                layout_doc = item

        yield _emit(
            StageEvent(
                node="linearize",
                stage="Building text stream with figure placeholders…",
            )
        )
        linearized = linearize_layout_document(layout_doc)

        yield _emit(
            StageEvent(
                node="ocr_question_paper",
                stage="OCR text regions…",
            )
        )

        async for item in heartbeat_while(
            ocr_files(page_files, subject=subject),
            message="OCR question paper…",
        ):
            if isinstance(item, str):
                yield item
            else:
                _, question_paper_ocr = item

        merged_text = _merge_layout_and_ocr(
            linearized.text,
            question_paper_ocr.text,
            token_to_label={
                token: (figure.fig_label or figure.caption or token)
                for token, figure in linearized.token_to_figure.items()
            },
        )
        # Prefer linearized tokens if merge dropped them
        if linearized.token_to_figure and "[FIG_" not in merged_text.upper():
            extras = "\n".join(f"[{token}]" for token in linearized.token_to_figure)
            merged_text = (merged_text + "\n\n" + extras).strip()
        question_paper_ocr = OcrAggregate(
            text=merged_text,
            confidence=question_paper_ocr.confidence,
        )

        yield _emit(
            StageEvent(
                node="extract_questions",
                stage="Extracting questions from question paper",
            )
        )
        async for item in heartbeat_while(
            extract_questions(
                question_paper_ocr.text,
                layout_text=linearized.text,
                subject=subject,
            ),
            message="Extracting questions…",
        ):
            if isinstance(item, str):
                yield item
            else:
                questions_result = item

        yield _emit(
            StageEvent(
                node="bind_figures",
                stage="Attaching figure crops to questions…",
            )
        )

        bound_questions, page_assets = bind_figures_to_questions(
            questions_result.items,
            linearized,
        )
        _strip_fig_tokens_from_questions(bound_questions)

        result = QuestionSetupResult(
            questions=bound_questions,
            questionPaperOcr=question_paper_ocr,
            pageAssets=page_assets,
            extractionPipeline="layout-v1",
        )
        yield _emit(QuestionSetupResultEvent(data=result))
    except Exception as exc:
        logger.exception("extract pipeline failed")
        message = str(exc).strip() or type(exc).__name__
        yield _emit(ErrorEvent(message=message))
