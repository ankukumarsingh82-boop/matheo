#!/usr/bin/env python3
"""Optional E2E smoke test against a local PDF fixture."""

from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

DEFAULT_PDF = Path.home() / "Documents" / "AmitSirQuestionPaper.pdf"


async def main() -> int:
    pdf_path = Path(os.getenv("AMIT_SIR_PDF", str(DEFAULT_PDF)))
    if not pdf_path.is_file():
        print(f"Skip E2E: PDF not found at {pdf_path}", file=sys.stderr)
        return 0

    from app.question_setup_pipeline import run_extract_questions_stream
    from app.schemas import UploadFileMeta

    data = pdf_path.read_bytes()
    files = [
        UploadFileMeta(
            filename=pdf_path.name,
            content_type="application/pdf",
            data=data,
        )
    ]

    setup = None
    async for line in run_extract_questions_stream(files):
        event = json.loads(line)
        if event.get("type") == "question_setup_result":
            setup = event["data"]
        if event.get("type") == "error":
            print(event.get("message", "unknown error"), file=sys.stderr)
            return 1

    if not setup:
        print("No question_setup_result received", file=sys.stderr)
        return 1

    questions = setup.get("questions", [])
    ocr = setup.get("questionPaperOcr", {})
    print(json.dumps({
        "pdf": str(pdf_path),
        "question_count": len(questions),
        "ocr_chars": len(ocr.get("text") or ""),
        "first_question": questions[0]["question"][:120] if questions else None,
    }, indent=2))
    return 0 if questions else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
