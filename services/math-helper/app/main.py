from __future__ import annotations

import asyncio
import json

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse
from dotenv import load_dotenv
from schemas import (
    ChapterTestRequest,
    MarkSolutionRequest,
    QuestionEditRequest,
    AssessmentQuestion,
    WeeklyAssessmentRequest,
    AssessmentResponse,
    SolveRequest,
    SolveResponse,
)
from graph import solve_math_problem, stream_solve_math_problem
from assessment_generator import edit_assessment_question, generate_chapter_test, generate_weekly_assessment
from marking_scheme import seed_pgvector_index
from math_ocr import extract_math_ocr
from ocr_workflow import extract_wrong_note_pairs

load_dotenv()

app = FastAPI(title="Mathema Math Helper")


@app.exception_handler(RuntimeError)
async def runtime_error_handler(_, exc: RuntimeError):
    return JSONResponse(status_code=502, content={"detail": str(exc)})


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/solve", response_model=SolveResponse)
async def solve(req: SolveRequest):
    return await solve_math_problem(req)


@app.post("/solve/stream")
async def solve_stream(req: SolveRequest):
    return StreamingResponse(
        _ndjson(stream_solve_math_problem(req)), media_type="application/x-ndjson"
    )


@app.post("/mark-solution", response_model=SolveResponse)
async def mark_solution(req: MarkSolutionRequest):
    student_work = req.studentWork or req.studentAnswer
    return await solve_math_problem(
        SolveRequest(
            userId=req.userId,
            classLevel=req.classLevel,
            question=req.question,
            studentAnswer=student_work,
            studentFinalAnswer=req.studentAnswer,
            studentProfile=req.studentProfile,
        )
    )


@app.post("/wrong-notes/ocr-mark")
async def wrong_note_ocr_mark(
    files: list[UploadFile] = File(..., alias="file"),
    classLevel: int | None = Form(default=None),
    question: str | None = Form(default=None),
    studentAnswer: str | None = Form(default=None),
    studentProfileJson: str | None = Form(default=None),
):
    ocr_parts = await asyncio.gather(
        *[_extract_labelled_ocr_part(file, index) for index, file in enumerate(files)]
    )
    ocr = {
        "text": "\n\n".join(
            _label_ocr_part(part, "text") for part in ocr_parts if part.get("text")
        ),
        "latex": "\n\n".join(
            _label_ocr_part(part, "latex")
            for part in ocr_parts
            if part.get("latex") or part.get("text")
        ).strip(),
        "confidence": min(
            (
                part.get("confidence")
                for part in ocr_parts
                if isinstance(part.get("confidence"), (int, float))
            ),
            default=None,
        ),
        "source": "azure-openai",
        "pages": ocr_parts,
    }
    extracted_items = await extract_wrong_note_pairs(
        ocr_text=ocr["text"],
        supplied_question=question,
        supplied_student_answer=studentAnswer,
    )
    profile = json.loads(studentProfileJson) if studentProfileJson else None
    items = await asyncio.gather(
        *[
            _solve_extracted_item(item, index, classLevel, profile)
            for index, item in enumerate(extracted_items)
        ]
    )
    first = items[0]
    return {
        "ocr": ocr,
        "extracted": first["extracted"],
        "result": first["result"],
        "items": items,
    }


@app.post("/wrong-notes/ocr-mark/stream")
async def wrong_note_ocr_mark_stream(
    files: list[UploadFile] = File(..., alias="file"),
    classLevel: int | None = Form(default=None),
    question: str | None = Form(default=None),
    studentAnswer: str | None = Form(default=None),
    studentProfileJson: str | None = Form(default=None),
):
    async def events():
        yield {
            "type": "stage",
            "node": "ocr_extract",
            "stage": "Reading uploaded image/PDF content",
        }
        ocr_parts = await asyncio.gather(
            *[
                _extract_labelled_ocr_part(file, index)
                for index, file in enumerate(files)
            ]
        )
        ocr = {
            "text": "\n\n".join(
                _label_ocr_part(part, "text") for part in ocr_parts if part.get("text")
            ),
            "latex": "\n\n".join(
                _label_ocr_part(part, "latex")
                for part in ocr_parts
                if part.get("latex") or part.get("text")
            ).strip(),
            "confidence": min(
                (
                    part.get("confidence")
                    for part in ocr_parts
                    if isinstance(part.get("confidence"), (int, float))
                ),
                default=None,
            ),
            "source": "azure-openai",
            "pages": ocr_parts,
        }
        yield {
            "type": "stage",
            "node": "extract_wrong_note_parts",
            "stage": "Separating question-answer pairs",
        }
        extracted_items = await extract_wrong_note_pairs(
            ocr_text=ocr["text"],
            supplied_question=question,
            supplied_student_answer=studentAnswer,
        )
        profile = json.loads(studentProfileJson) if studentProfileJson else None
        yield {
            "type": "stage",
            "node": "solve_extracted_items",
            "stage": f"Solving {len(extracted_items)} extracted question-answer pair(s)",
        }
        tasks = [
            asyncio.create_task(_solve_extracted_item(item, index, classLevel, profile))
            for index, item in enumerate(extracted_items)
        ]
        items = []
        for task in asyncio.as_completed(tasks):
            item_result = await task
            items.append(item_result)
            yield {"type": "item_result", "data": item_result}
        items.sort(key=lambda item: item["index"])
        first = items[0]
        yield {
            "type": "result",
            "data": {
                "ocr": ocr,
                "extracted": first["extracted"],
                "result": first["result"],
                "items": items,
            },
        }

    return StreamingResponse(_ndjson(events()), media_type="application/x-ndjson")


async def _solve_extracted_item(
    extracted: dict,
    index: int,
    class_level: int | None,
    profile: dict | None,
) -> dict:
    result = await solve_math_problem(
        SolveRequest(
            classLevel=class_level,
            question=extracted["question"],
            studentAnswer=(
                extracted.get("studentWork") if extracted.get("hasStudentWork") else None
            ),
            studentFinalAnswer=extracted.get("studentAnswer"),
            studentProfile=profile,
        )
    )
    return {"index": index, "extracted": extracted, "result": result}


async def _ndjson(events):
    async for event in events:
        yield json.dumps(event, ensure_ascii=False) + "\n"


async def _extract_labelled_ocr_part(file: UploadFile, index: int) -> dict:
    part = await extract_math_ocr(file)
    return {
        **part,
        "fileIndex": index + 1,
        "fileName": file.filename or f"upload-{index + 1}",
    }


def _label_ocr_part(part: dict, field: str) -> str:
    value = str(part.get(field) or part.get("text") or "").strip()
    label = f"File {part.get('fileIndex')}: {part.get('fileName') or 'upload'}"
    return f"{label}\n{value}" if value else ""


@app.post("/marking-schemes/reindex")
async def reindex_marking_schemes():
    try:
        return await seed_pgvector_index()
    except RuntimeError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.post("/assessments/chapter-test", response_model=AssessmentResponse)
async def chapter_test(req: ChapterTestRequest):
    try:
        return await generate_chapter_test(req)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.post("/assessments/weekly", response_model=AssessmentResponse)
async def weekly_assessment(req: WeeklyAssessmentRequest):
    try:
        return await generate_weekly_assessment(req)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.post("/assessments/question-edit", response_model=AssessmentQuestion)
async def question_edit(req: QuestionEditRequest):
    try:
        return await edit_assessment_question(req)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
