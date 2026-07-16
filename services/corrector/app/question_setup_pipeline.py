from __future__ import annotations

import json
from collections.abc import AsyncIterator, Sequence

from app.diagram_generator import enrich_questions_with_diagrams
from app.ocr import MAX_FILES, ocr_files
from app.pdf_utils import split_pdf_into_pages
from app.question_extractor import extract_questions
from app.schemas import (
    ErrorEvent,
    QuestionSetupResult,
    QuestionSetupResultEvent,
    StageEvent,
    UploadFileMeta,
)
from app.stream_utils import heartbeat_while


def _emit(event) -> str:
    return json.dumps(event.model_dump(), ensure_ascii=False) + "\n"


async def run_extract_questions_stream(
    question_paper_files: Sequence[UploadFileMeta],
) -> AsyncIterator[str]:
    try:
        yield _emit(
            StageEvent(
                node="ocr_question_paper",
                stage="OCR question paper…",
            )
        )
        ocr_inputs: list[UploadFileMeta] = []
        for upload in question_paper_files:
            ocr_inputs.extend(split_pdf_into_pages(upload))

        if len(ocr_inputs) > MAX_FILES:
            raise ValueError(
                f"PDF has {len(ocr_inputs)} pages; maximum {MAX_FILES} pages allowed per upload. "
                "Split the document or upload fewer pages."
            )

        async for item in heartbeat_while(
            ocr_files(ocr_inputs),
            message="OCR question paper…",
        ):
            if isinstance(item, str):
                yield item
            else:
                _, question_paper_ocr = item

        yield _emit(
            StageEvent(
                node="extract_questions",
                stage="Extracting questions from question paper",
            )
        )
        async for item in heartbeat_while(
            extract_questions(question_paper_ocr.text),
            message="Extracting questions…",
        ):
            if isinstance(item, str):
                yield item
            else:
                questions_result = item

        yield _emit(
            StageEvent(
                node="generate_diagrams",
                stage="Generating diagrams from descriptions…",
            )
        )
        async for item in heartbeat_while(
            enrich_questions_with_diagrams(
                questions_result.items,
                ocr_inputs,
                ocr_text=question_paper_ocr.text,
            ),
            message="Generating diagrams…",
        ):
            if isinstance(item, str):
                yield item
            else:
                questions_with_diagrams = item

        result = QuestionSetupResult(
            questions=questions_with_diagrams,
            questionPaperOcr=question_paper_ocr,
        )
        yield _emit(QuestionSetupResultEvent(data=result))
    except Exception as exc:
        yield _emit(ErrorEvent(message=str(exc)))
