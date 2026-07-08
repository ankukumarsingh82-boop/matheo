from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import ValidationError

from app.auth import BasicAuthMiddleware
from app.llm import settings
from app.pipeline import run_mark_candidates_stream
from app.question_setup_pipeline import run_extract_questions_stream
from app.schemas import QuestionOnlySetup, UploadFileMeta

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="AI Math Corrector", version="3.0.0")

UI_DIST = Path(__file__).resolve().parents[2] / "corrector-ui" / "dist"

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
        ],
    }


@app.post("/corrector/extract-questions")
async def extract_questions(
    questionPaper: list[UploadFile] = File(...),
    stream: bool = Form(True),
):
    if not questionPaper:
        return JSONResponse({"error": "questionPaper is required"}, status_code=400)

    question_files = await _read_upload_files(questionPaper)

    if not stream:
        lines: list[str] = []
        async for line in run_extract_questions_stream(question_files):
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
                async for line in run_extract_questions_stream(question_files):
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
