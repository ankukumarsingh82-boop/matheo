from __future__ import annotations

import asyncio
import json
from unittest.mock import AsyncMock, patch

from app.ocr import ocr_files
from app.pipeline import run_homework_ocr_stage_stream
from app.schemas import OcrFileResult, UploadFileMeta
from app.stream_utils import emit_heartbeat


def test_emit_heartbeat_includes_node():
    parsed = json.loads(emit_heartbeat("Reading…", node="ocr_answer_sheet").strip())
    assert parsed["type"] == "heartbeat"
    assert parsed["stage"] == "Reading…"
    assert parsed["node"] == "ocr_answer_sheet"


def test_ocr_files_reports_page_progress():
    files = [
        UploadFileMeta(filename="p1.png", content_type="image/png", data=b"\x89PNG"),
        UploadFileMeta(filename="p2.png", content_type="image/png", data=b"\x89PNG"),
    ]
    fake = OcrFileResult(text="ok", latex="", confidence=0.9)
    seen: list[tuple[int, int, str]] = []

    async def on_progress(done: int, total: int, filename: str) -> None:
        seen.append((done, total, filename))

    with patch("app.ocr.ocr_single_file", new_callable=AsyncMock, return_value=fake):
        asyncio.run(ocr_files(files, document_type="default", on_progress=on_progress))

    assert (0, 0, "") in seen
    assert (0, 2, "") in seen
    assert (1, 2, "p1.png") in seen or (1, 2, "p2.png") in seen
    assert (2, 2, "p1.png") in seen or (2, 2, "p2.png") in seen


def test_homework_ocr_stream_emits_progress_then_result():
    upload = UploadFileMeta(filename="sheet.png", content_type="image/png", data=b"\x89PNG")
    fake = OcrFileResult(text="Q1: 4", latex="", confidence=0.8)

    async def collect() -> list[dict]:
        events: list[dict] = []
        with (
            patch(
                "app.answer_sheet_preprocess.prepare_answer_sheet_files_for_ocr",
                new_callable=AsyncMock,
                return_value=[upload],
            ),
            patch("app.ocr.ocr_single_file", new_callable=AsyncMock, return_value=fake),
        ):
            async for line in run_homework_ocr_stage_stream([upload], questions=[]):
                events.append(json.loads(line.strip()))
        return events

    events = asyncio.run(collect())
    types = [event.get("type") for event in events]
    assert "stage" in types
    assert "ocr_result" in types
    result = next(event for event in events if event["type"] == "ocr_result")
    assert "Q1: 4" in result["data"]["text"]
