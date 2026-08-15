#!/usr/bin/env python3
"""Fine-grained timed dump: preprocess → OCR → clean → slicer → extract →
coverage/grounding → map → mark into a per-student fine/ folder.

Usage:
  cd services/corrector
  PYTHONPATH=. python scripts/e2e_fine_dump.py \\
    --setup /path/to/grading-setup.json \\
    --answer /path/to/page1.png --answer /path/to/page2.png \\
    --out tmp_e2e/<run_id>/student1@vedora.local/fine
"""

from __future__ import annotations

import argparse
import asyncio
import json
import mimetypes
import os
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))


def _mime_for(path: Path) -> str:
    guessed, _ = mimetypes.guess_type(path.name)
    if guessed:
        return guessed
    if path.suffix.lower() == ".pdf":
        return "application/pdf"
    return "application/octet-stream"


def _write_json(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=str), encoding="utf-8")


def _write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _load_files(paths: list[Path]):
    from app.schemas import UploadFileMeta

    files = []
    for path in paths:
        if not path.is_file():
            raise FileNotFoundError(f"Answer file not found: {path}")
        files.append(
            UploadFileMeta(
                filename=path.name,
                content_type=_mime_for(path),
                data=path.read_bytes(),
            )
        )
    return files


def _summarize(text: str, *, head: int = 400, tail: int = 200) -> str:
    text = text or ""
    if len(text) <= head + tail + 20:
        return text
    return f"{text[:head]}\n…\n{text[-tail:]}"


async def run_fine_dump(args: argparse.Namespace) -> dict:
    from app.ai_marking import mark_with_ai
    from app.answer_extractor import extract_answers
    from app.answer_slicer import build_slice_hints, slice_answer_sheet
    from app.extraction_validator import apply_grounding_and_merge, ensure_coverage
    from app.image_preprocess import preprocess_student_image
    from app.ocr import _prefer_ocr_text, ocr_single_file, question_stems_for_ocr
    from app.pipeline import _to_item_result
    from app.question_answer_mapper import map_questions_to_answers
    from app.schemas import QuestionOnlySetup
    from app.trace import reset_trace_counter_for_tests, trace_label
    from app.utils import (
        dedupe_text,
        prepare_answer_sheet_ocr_for_extraction,
        validate_question_only_setup,
    )

    setup_path = Path(args.setup).expanduser().resolve()
    answer_paths = [Path(p).expanduser().resolve() for p in args.answer]
    out = Path(args.out).expanduser().resolve()
    out.mkdir(parents=True, exist_ok=True)
    llm_dir = out / "llm"
    llm_dir.mkdir(parents=True, exist_ok=True)
    os.environ["CORRECTOR_TRACE_DIR"] = str(llm_dir)
    reset_trace_counter_for_tests()

    setup = QuestionOnlySetup.model_validate_json(setup_path.read_text(encoding="utf-8"))
    validate_question_only_setup(setup)
    files = _load_files(answer_paths)
    stems = question_stems_for_ocr(setup.questions)
    timings: dict[str, float] = {}
    wall_start = datetime.now(timezone.utc).isoformat()

    # --- 1 Preprocess (via same helper the live OCR path uses) ---
    from app.answer_sheet_preprocess import prepare_answer_sheet_files_for_ocr
    from app.schemas import UploadFileMeta

    prep_dir = out / "01-preprocess"
    prep_dir.mkdir(parents=True, exist_ok=True)
    t0 = time.perf_counter()
    prepared = await prepare_answer_sheet_files_for_ocr(files, max_files=32)
    prep_metas: list[dict] = []
    for index, file in enumerate(prepared, start=1):
        out_name = f"page{index}.png" if file.content_type.startswith("image/") else f"page{index}{Path(file.filename).suffix}"
        out_path = prep_dir / out_name
        out_path.write_bytes(file.data)
        meta = {
            "filename": file.filename,
            "out": out_name,
            "contentType": file.content_type,
            "bytes": len(file.data),
        }
        # Also dump direct preprocess meta for non-PDF images when possible.
        if file.content_type.startswith("image/") and index <= len(files):
            try:
                direct = preprocess_student_image(files[index - 1].data)
                meta["steps"] = direct.meta.get("steps") if isinstance(direct.meta, dict) else None
                _write_json(prep_dir / f"page{index}_meta.json", {**meta, **(direct.meta or {})})
            except Exception as exc:  # noqa: BLE001
                meta["preprocessNote"] = str(exc)
                _write_json(prep_dir / f"page{index}_meta.json", meta)
        else:
            _write_json(prep_dir / f"page{index}_meta.json", meta)
        prep_metas.append(meta)
    timings["preprocess"] = time.perf_counter() - t0
    print(f"[fine] preprocess {timings['preprocess']:.3f}s files={len(prepared)}", flush=True)

    # --- 2 OCR (on already-preprocessed files; document_type default avoids double preprocess) ---
    t0 = time.perf_counter()
    raw_parts: list[str] = []
    with trace_label("ocr"):
        for index, meta in enumerate(prepared, start=1):
            ocr = await ocr_single_file(
                meta,
                document_type="answer_sheet",
                question_stems=stems,
            )
            combined = dedupe_text(
                _prefer_ocr_text(ocr.text, ocr.latex, document_type="answer_sheet")
            )
            raw_parts.append(f"File {index}: {meta.filename}\n{combined}")
    aggregate_raw = "\n\n".join(raw_parts)
    timings["ocr"] = time.perf_counter() - t0
    _write_text(out / "02-ocr.txt", aggregate_raw)
    print(f"[fine] ocr {timings['ocr']:.3f}s chars={len(aggregate_raw)}", flush=True)

    # --- 3 Clean ---
    t0 = time.perf_counter()
    cleaned = prepare_answer_sheet_ocr_for_extraction(aggregate_raw)
    timings["clean"] = time.perf_counter() - t0
    _write_text(out / "03-clean.txt", cleaned)
    print(f"[fine] clean {timings['clean']:.3f}s", flush=True)

    # --- 4 Slicer ---
    t0 = time.perf_counter()
    slices = slice_answer_sheet(cleaned, setup.questions)
    hints = build_slice_hints(slices)
    timings["slicer"] = time.perf_counter() - t0
    _write_json(
        out / "04-slices.json",
        {
            "slices": slices,
            "hints": hints,
            "nonempty": {k: bool((v or "").strip()) for k, v in slices.items()},
            "q_attr_hits": sum(1 for v in slices.values() if "q=" in (v or "")),
        },
    )
    print(f"[fine] slicer {timings['slicer']:.3f}s keys={len(slices)}", flush=True)

    # --- 5 Extract LLM ---
    t0 = time.perf_counter()
    with trace_label("extract"):
        extract_result = await extract_answers(
            cleaned,
            setup.questions,
            slice_hints=hints,
            answer_slices=slices,
        )
    timings["extract"] = time.perf_counter() - t0
    _write_json(
        out / "05-extract.json",
        {"items": [item.model_dump(mode="json") for item in extract_result.items]},
    )
    print(f"[fine] extract {timings['extract']:.3f}s items={len(extract_result.items)}", flush=True)

    # --- 6 Coverage + grounding ---
    t0 = time.perf_counter()
    items, retried = await ensure_coverage(extract_result.items, cleaned, setup.questions)
    merged, grounding_failures = apply_grounding_and_merge(
        items, slices, cleaned, setup.questions
    )
    timings["coverage_grounding"] = time.perf_counter() - t0
    telemetry = {
        "extractionPath": "llm_retry" if retried else "llm",
        "sliceCoverage": round(
            sum(1 for q in setup.questions if slices.get(q.questionNumber, "").strip())
            / max(len(setup.questions), 1),
            3,
        ),
        "groundingFailures": grounding_failures,
        "retried": retried,
    }
    _write_json(
        out / "06-coverage-grounding.json",
        {
            "telemetry": telemetry,
            "items": [item.model_dump(mode="json") for item in merged],
        },
    )
    print(
        f"[fine] coverage+grounding {timings['coverage_grounding']:.3f}s "
        f"failures={grounding_failures}",
        flush=True,
    )

    # --- 7 Map ---
    t0 = time.perf_counter()
    matched = map_questions_to_answers(setup, merged, slices)
    timings["map"] = time.perf_counter() - t0
    matched_by = Counter(item.matchedBy or "none" for item in matched)
    _write_json(
        out / "07-matched.json",
        {
            "matchedByCounts": dict(matched_by),
            "items": [item.model_dump(mode="json") for item in matched],
        },
    )
    print(f"[fine] map {timings['map']:.3f}s matchedBy={dict(matched_by)}", flush=True)

    # --- 8 Mark ---
    t0 = time.perf_counter()
    mark_items = []
    for item in matched:
        marked = await mark_with_ai(item)
        result = _to_item_result(item, marked.result, marked.rendered_prompt)
        mark_items.append(result.model_dump(mode="json"))
    timings["mark"] = time.perf_counter() - t0
    total_awarded = sum(float(x["marking"]["awardedMarks"]) for x in mark_items)
    total_possible = sum(float(x["marking"]["totalMarks"]) for x in mark_items)
    _write_json(
        out / "08-marks.json",
        {
            "totalAwarded": total_awarded,
            "totalPossible": total_possible,
            "items": mark_items,
        },
    )
    print(
        f"[fine] mark {timings['mark']:.3f}s score={total_awarded}/{total_possible}",
        flush=True,
    )

    timings["total"] = sum(timings.values())
    wall_end = datetime.now(timezone.utc).isoformat()
    payload = {
        "generatedAt": wall_end,
        "wallStart": wall_start,
        "wallEnd": wall_end,
        "setup": str(setup_path),
        "answers": [str(p) for p in answer_paths],
        "classLevel": setup.classLevel,
        "questionCount": len(setup.questions),
        "timingsSeconds": timings,
        "telemetry": telemetry,
        "matchedByCounts": dict(matched_by),
        "score": {"awarded": total_awarded, "possible": total_possible},
        "ocrChars": len(aggregate_raw),
        "cleanChars": len(cleaned),
        "excerpts": {
            "ocrHeadTail": _summarize(aggregate_raw),
            "cleanHeadTail": _summarize(cleaned),
        },
        "preprocess": prep_metas,
    }
    _write_json(out / "timings.json", payload)
    print(f"[fine] done → {out}", flush=True)
    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description="E2E fine timed dump for one student")
    parser.add_argument("--setup", required=True)
    parser.add_argument("--answer", action="append", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    asyncio.run(run_fine_dump(args))


if __name__ == "__main__":
    main()
