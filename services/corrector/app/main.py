from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path

from dotenv import load_dotenv

# Host uvicorn does not inherit compose env_file. Load local .env before any
# os.getenv / layout_configured checks. Existing process env still wins.
_APP_FILE = Path(__file__).resolve()
load_dotenv(_APP_FILE.parents[1] / ".env")
load_dotenv(_APP_FILE.parents[3] / ".env")

from fastapi import FastAPI, File, Form, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from app.auth import BasicAuthMiddleware
from app.answer_extractor import EXTRACT_CONCURRENCY
from app.azure_layout import layout_configured
from app.llm import GRADING_MAX_CHAT_LLM_CALLS, chat_llm_budget, settings
from app.ocr import OCR_CONCURRENCY
from app.pipeline import (
    MARKING_CONCURRENCY,
    run_homework_extract_stage,
    run_homework_mark_stage,
    run_homework_ocr_stage,
    run_homework_ocr_stage_stream,
    run_mark_candidates_stream,
)
from app.question_setup_pipeline import run_extract_questions_stream
from app.schemas import ExtractedStudentAnswer, QuestionOnlySetup, UploadFileMeta
from app.solver import solve_questions
from app.utils import validate_question_only_setup

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

logger.info(
    "corrector concurrency: OCR=%s MARKING=%s EXTRACT=%s chat_llm_budget=%s layout_di=%s",
    OCR_CONCURRENCY,
    MARKING_CONCURRENCY,
    EXTRACT_CONCURRENCY,
    GRADING_MAX_CHAT_LLM_CALLS,
    layout_configured(),
)

app = FastAPI(title="AI Math Corrector", version="3.0.0")

UI_DIST = Path(__file__).resolve().parents[2] / "corrector-ui" / "dist"
STATIC_DIR = Path(__file__).resolve().parent.parent / "static"

app.add_middleware(BasicAuthMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if UI_DIST.exists():
    app.mount("/assets", StaticFiles(directory=UI_DIST / "assets"), name="assets")
    fonts_dir = UI_DIST / "fonts"
    if fonts_dir.is_dir():
        app.mount("/fonts", StaticFiles(directory=fonts_dir), name="fonts")

    @app.get("/")
    async def serve_ui():
        return FileResponse(
            UI_DIST / "index.html",
            headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
        )

    @app.get("/favicon.svg")
    async def serve_favicon():
        return FileResponse(UI_DIST / "favicon.svg")


async def _read_upload_files(files: list[UploadFile]) -> list[UploadFileMeta]:
    result: list[UploadFileMeta] = []
    for upload in files:
        data = await upload.read()
        result.append(
            UploadFileMeta(
                filename=upload.filename or "unknown",
                content_type=upload.content_type or "application/octet-stream",
                data=data,
            )
        )
    return result


def _ndjson_headers() -> dict[str, str]:
    return {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
    }


def _error_stream(message: str) -> StreamingResponse:
    return StreamingResponse(
        iter([json.dumps({"type": "error", "message": message}) + "\n"]),
        media_type="application/x-ndjson; charset=utf-8",
        headers=_ndjson_headers(),
    )


async def _form_field_text(form, key: str) -> str:
    value = form.get(key)
    if value is None:
        raise ValueError(f"{key} is required")
    if hasattr(value, "read"):
        raw = await value.read()
        return raw.decode("utf-8") if isinstance(raw, bytes) else str(raw)
    return str(value)


async def _parse_mark_candidates_request(
    request: Request,
) -> tuple[QuestionOnlySetup, list[tuple[str, str, list[UploadFileMeta]]]]:
    form = await request.form()
    setup_text = await _form_field_text(form, "setup")
    candidates_text = await _form_field_text(form, "candidates")

    setup = QuestionOnlySetup.model_validate_json(setup_text)
    candidates_raw = json.loads(candidates_text)
    if not isinstance(candidates_raw, list) or not candidates_raw:
        raise ValueError("candidates must be a non-empty JSON array")

    candidate_tuples: list[tuple[str, str, list[UploadFileMeta]]] = []
    for entry in candidates_raw:
        candidate_id = str(entry.get("candidateId", "")).strip()
        candidate_name = str(entry.get("candidateName", "")).strip()
        if not candidate_id or not candidate_name:
            raise ValueError("Each candidate needs candidateId and candidateName")
        field_name = f"answerSheet_{candidate_id}"
        uploads = form.getlist(field_name)
        if not uploads:
            raise ValueError(f"Missing answer sheet files for candidate {candidate_id}")
        files: list[UploadFileMeta] = []
        for upload in uploads:
            if hasattr(upload, "read"):
                data = await upload.read()
                files.append(
                    UploadFileMeta(
                        filename=upload.filename or "unknown",
                        content_type=upload.content_type or "application/octet-stream",
                        data=data,
                    )
                )
        if not files:
            raise ValueError(f"Missing answer sheet files for candidate {candidate_id}")
        candidate_tuples.append((candidate_id, candidate_name, files))

    return setup, candidate_tuples


@app.get("/health")
async def health():
    return {"status": "ok", "app": "AI Math Corrector", "flow": "ai-marking"}


@app.get("/api/info")
async def info():
    return {
        "app": "AI Math Corrector",
        "version": "3.0.0",
        "ui": "corrector-ui",
        "flow": "ai-marking",
        "endpoints": [
            "/",
            "/health",
            "/api/info",
            "/corrector/extract-questions",
            "/corrector/mark-candidates",
            "/corrector/homework/ocr",
            "/corrector/homework/extract",
            "/corrector/homework/mark",
            "/corrector/homework/solve",
            "/corrector/diagram/describe",
            "/corrector/preprocess-preview",
            "/corrector/preprocess-preview/ui",
        ],
    }


@app.get("/corrector/preprocess-preview/ui")
async def preprocess_preview_ui():
    """Browser UI to upload a student photo and download the processed PNG."""
    page = STATIC_DIR / "preprocess_preview.html"
    if not page.is_file():
        return JSONResponse({"error": "preprocess preview UI missing"}, status_code=404)
    return FileResponse(
        page,
        media_type="text/html; charset=utf-8",
        headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
    )


@app.post("/corrector/extract-questions")
async def extract_questions(
    questionPaper: list[UploadFile] = File(...),
    stream: bool = Form(True),
    subject: str = Form("math"),
):
    if not questionPaper:
        return JSONResponse({"error": "questionPaper is required"}, status_code=400)

    question_files = await _read_upload_files(questionPaper)

    if not stream:
        lines: list[str] = []
        async for line in run_extract_questions_stream(question_files, subject=subject):
            lines.append(line)
        for line in reversed(lines):
            event = json.loads(line)
            if event.get("type") == "question_setup_result":
                return event["data"]
            if event.get("type") == "error":
                return JSONResponse({"error": event["message"]}, status_code=500)
        return JSONResponse({"error": "No result from extraction"}, status_code=500)

    timeout_seconds = settings.corrector_timeout_ms / 1000

    async def stream_setup():
        try:
            yield json.dumps(
                {
                    "type": "stage",
                    "node": "receive",
                    "stage": "Upload received — reading files…",
                },
                ensure_ascii=False,
            ) + "\n"

            async with asyncio.timeout(timeout_seconds):
                async for line in run_extract_questions_stream(
                    question_files, subject=subject
                ):
                    yield line
        except TimeoutError:
            yield (
                '{"type":"error","message":"Request timed out. Try fewer or smaller images."}\n'
            )
        except Exception as exc:
            logger.exception("extract-questions stream failed")
            yield json.dumps({"type": "error", "message": str(exc)}) + "\n"

    return StreamingResponse(
        stream_setup(),
        media_type="application/x-ndjson; charset=utf-8",
        headers=_ndjson_headers(),
    )


@app.post("/corrector/diagram/describe")
async def diagram_describe(request: Request):
    """Publish-time figure → text caption (grading / admin only)."""
    from app.diagram_describe import DiagramDescribeRequest, describe_diagrams

    try:
        body = await request.json()
        payload = DiagramDescribeRequest.model_validate(body)
    except Exception as exc:  # noqa: BLE001
        return JSONResponse({"error": str(exc)}, status_code=400)

    try:
        result = await describe_diagrams(payload)
        return result.model_dump()
    except Exception as exc:
        logger.exception("diagram describe failed")
        return JSONResponse({"error": str(exc)}, status_code=500)


@app.post("/corrector/preprocess-preview")
async def preprocess_preview(
    image: UploadFile | None = File(None),
    file: UploadFile | None = File(None),
    debug: bool = Query(False),
):
    """Preview-only: deskew / crop / adaptive-binarize a student photo → PNG download.

    Does not run OCR and does not affect the homework grading path.
    """
    import base64
    from pathlib import PurePosixPath

    from app.image_preprocess import ImagePreprocessError, preprocess_student_image
    from app.ocr import MAX_FILE_BYTES

    upload = image or file
    if upload is None:
        return JSONResponse(
            {"error": "multipart field 'image' (or 'file') is required"},
            status_code=400,
        )

    content_type = (upload.content_type or "").lower()
    filename = upload.filename or "student.jpg"
    if content_type and not content_type.startswith("image/"):
        return JSONResponse(
            {"error": f"only image/* accepted (got {content_type}); PDF not supported in preview"},
            status_code=400,
        )
    if filename.lower().endswith(".pdf"):
        return JSONResponse(
            {"error": "PDF not supported in preprocess preview; upload JPEG/PNG/WebP"},
            status_code=400,
        )

    data = await upload.read()
    if not data:
        return JSONResponse({"error": "empty upload"}, status_code=400)
    if len(data) > MAX_FILE_BYTES:
        return JSONResponse(
            {"error": f"file exceeds {MAX_FILE_BYTES} byte limit"},
            status_code=400,
        )

    try:
        result = preprocess_student_image(data)
    except ImagePreprocessError as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)
    except Exception as exc:  # noqa: BLE001
        logger.exception("preprocess-preview failed")
        return JSONResponse({"error": str(exc)}, status_code=500)

    stem = PurePosixPath(filename).stem or "student"
    out_name = f"{stem}-preprocessed.png"

    if debug:
        return JSONResponse(
            {
                "meta": result.meta,
                "filename": out_name,
                "pngBase64": base64.b64encode(result.png_bytes).decode("ascii"),
            }
        )

    return Response(
        content=result.png_bytes,
        media_type="image/png",
        headers={
            "Content-Disposition": f'attachment; filename="{out_name}"',
            "X-Preprocess-Skew-Degrees": str(result.meta.get("skewDegrees", 0)),
            "X-Preprocess-Cropped": "1" if result.meta.get("cropped") else "0",
            "X-Preprocess-Width": str(result.meta.get("width", "")),
            "X-Preprocess-Height": str(result.meta.get("height", "")),
        },
    )


@app.post("/corrector/mark-candidates")
async def mark_candidates(request: Request):
    timeout_seconds = settings.corrector_timeout_ms / 1000

    try:
        setup, candidate_tuples = await _parse_mark_candidates_request(request)
    except (ValidationError, json.JSONDecodeError, ValueError) as exc:
        return _error_stream(str(exc))

    async def stream_all():
        try:
            yield json.dumps(
                {
                    "type": "stage",
                    "node": "receive",
                    "stage": "Upload received — starting marking…",
                },
                ensure_ascii=False,
            ) + "\n"

            async with asyncio.timeout(timeout_seconds * max(len(candidate_tuples), 1)):
                async for line in run_mark_candidates_stream(setup, candidate_tuples):
                    yield line
        except TimeoutError:
            yield (
                '{"type":"error","message":"Request timed out. Try fewer or smaller images."}\n'
            )
        except Exception as exc:
            logger.exception("mark-candidates stream failed")
            yield json.dumps({"type": "error", "message": str(exc)}, ensure_ascii=False) + "\n"

    return StreamingResponse(
        stream_all(),
        media_type="application/x-ndjson; charset=utf-8",
        headers=_ndjson_headers(),
    )


@app.post("/corrector/homework/ocr")
async def homework_ocr(
    answerSheet: list[UploadFile] = File(...),
    setup: str | None = Form(None),
    questions: str | None = Form(None),
    stream: bool = Form(False),
):
    if not answerSheet:
        return JSONResponse({"error": "answerSheet is required"}, status_code=400)

    answer_files = await _read_upload_files(answerSheet)
    timeout_seconds = settings.corrector_timeout_ms / 1000
    stem_questions = None
    ocr_subject = None
    try:
        if setup and setup.strip():
            raw_setup = json.loads(setup)
            if isinstance(raw_setup, dict):
                stem_questions = raw_setup.get("questions") or []
                raw_subject = raw_setup.get("subject")
                if isinstance(raw_subject, str) and raw_subject.strip():
                    ocr_subject = raw_subject.strip()
            elif isinstance(raw_setup, list):
                stem_questions = raw_setup
            else:
                raise ValueError("setup must be an object with questions or a questions array")
            if not isinstance(stem_questions, list):
                raise ValueError("setup.questions must be a JSON array")
        elif questions and questions.strip():
            raw = json.loads(questions)
            if not isinstance(raw, list):
                raise ValueError("questions must be a JSON array")
            stem_questions = raw
    except (json.JSONDecodeError, ValueError, TypeError) as exc:
        return JSONResponse({"error": f"Invalid setup/questions: {exc}"}, status_code=400)

    if stream:
        async def stream_ocr():
            try:
                async with asyncio.timeout(timeout_seconds):
                    async for line in run_homework_ocr_stage_stream(
                        answer_files,
                        questions=stem_questions,
                        subject=ocr_subject,
                    ):
                        yield line
            except TimeoutError:
                yield (
                    '{"type":"error","message":"OCR timed out. Try fewer or smaller images."}\n'
                )
            except Exception as exc:
                logger.exception("homework OCR stream failed")
                yield json.dumps({"type": "error", "message": str(exc)}, ensure_ascii=False) + "\n"

        return StreamingResponse(
            stream_ocr(),
            media_type="application/x-ndjson; charset=utf-8",
            headers=_ndjson_headers(),
        )

    try:
        async with asyncio.timeout(timeout_seconds):
            ocr = await run_homework_ocr_stage(
                answer_files, questions=stem_questions, subject=ocr_subject
            )
        return {
            "text": ocr.text,
            "latex": ocr.latex,
            "rawText": ocr.rawText,
            "stems": ocr.stems,
        }
    except TimeoutError:
        return JSONResponse(
            {"error": "OCR timed out. Try fewer or smaller images."},
            status_code=504,
        )
    except Exception as exc:
        logger.exception("homework OCR failed")
        return JSONResponse({"error": str(exc)}, status_code=500)


@app.post("/corrector/homework/extract")
async def homework_extract(request: Request):
    timeout_seconds = settings.corrector_timeout_ms / 1000
    try:
        body = await request.json()
        setup = QuestionOnlySetup.model_validate(body["setup"])
        ocr_text = str(body.get("ocrText") or "")
        if not ocr_text.strip():
            raise ValueError("ocrText is required")
    except (ValidationError, json.JSONDecodeError, KeyError, ValueError) as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)

    try:
        async with asyncio.timeout(timeout_seconds):
            with chat_llm_budget():
                answers, slices, telemetry, cleaned_ocr, slice_hints = (
                    await run_homework_extract_stage(setup, ocr_text)
                )
        return {
            "items": [item.model_dump() for item in answers],
            "slices": slices,
            "telemetry": telemetry,
            "cleanedOcr": cleaned_ocr,
            "sliceHints": slice_hints,
        }
    except TimeoutError:
        return JSONResponse(
            {"error": "Answer extraction timed out. Try fewer or smaller images."},
            status_code=504,
        )
    except Exception as exc:
        logger.exception("homework extract failed")
        return JSONResponse({"error": str(exc)}, status_code=500)


@app.post("/corrector/homework/solve")
async def homework_solve(request: Request):
    """Solve every question in the setup once (per assignment, not per student)."""
    timeout_seconds = settings.corrector_timeout_ms / 1000
    try:
        body = await request.json()
        setup = QuestionOnlySetup.model_validate(body["setup"])
        if not setup.questions:
            raise ValueError("setup.questions must be non-empty")
    except (ValidationError, json.JSONDecodeError, KeyError, ValueError) as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)

    try:
        async with asyncio.timeout(timeout_seconds):
            solutions = await solve_questions(setup)
        return {"items": [solution.model_dump() for solution in solutions]}
    except TimeoutError:
        return JSONResponse(
            {"error": "Solving timed out. Try again in a moment."},
            status_code=504,
        )
    except Exception as exc:
        logger.exception("homework solve failed")
        return JSONResponse({"error": str(exc)}, status_code=500)


@app.post("/corrector/homework/mark")
async def homework_mark(request: Request):
    timeout_seconds = settings.corrector_timeout_ms / 1000
    try:
        body = await request.json()
        setup = QuestionOnlySetup.model_validate(body["setup"])
        candidate_id = str(body.get("candidateId") or "").strip()
        candidate_name = str(body.get("candidateName") or "Student").strip()
        items = [ExtractedStudentAnswer.model_validate(item) for item in body.get("items") or []]
        slices = {str(key): str(value) for key, value in (body.get("slices") or {}).items()}
        if not candidate_id:
            raise ValueError("candidateId is required")
        # Reject setups with missing/zero marks up front so questions can
        # never be silently marked out of 0.
        validate_question_only_setup(setup)
    except (ValidationError, json.JSONDecodeError, KeyError, ValueError) as exc:
        return _error_stream(str(exc))

    async def stream_mark():
        try:
            yield json.dumps(
                {
                    "type": "stage",
                    "node": "map_answers",
                    "stage": f"Mapping questions to answers for {candidate_name}…",
                },
                ensure_ascii=False,
            ) + "\n"

            async with asyncio.timeout(timeout_seconds):
                with chat_llm_budget():
                    async for line in run_homework_mark_stage(
                        setup,
                        items,
                        slices,
                        candidate_id,
                        candidate_name,
                    ):
                        yield line
        except TimeoutError:
            yield (
                '{"type":"error","message":"Marking timed out. Try again in a moment."}\n'
            )
        except Exception as exc:
            logger.exception("homework mark failed")
            yield json.dumps({"type": "error", "message": str(exc)}, ensure_ascii=False) + "\n"

    return StreamingResponse(
        stream_mark(),
        media_type="application/x-ndjson; charset=utf-8",
        headers=_ndjson_headers(),
    )
