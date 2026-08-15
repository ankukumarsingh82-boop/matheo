#!/usr/bin/env python3
"""Run the homework pipeline for one student and dump every stage to disk.

Usage:
  cd services/corrector
  PYTHONPATH=. .venv/bin/python scripts/inspect_one_student.py \\
    --setup /path/to/grading-setup.json \\
    --answer /path/to/answer-sheet.pdf \\
    --out ../../artifacts/inspect/run1

LLM/OCR prompts land under ``{out}/llm/`` via CORRECTOR_TRACE_DIR.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import mimetypes
import os
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

# Allow `python scripts/inspect_one_student.py` from services/corrector.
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
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=str), encoding="utf-8")


def _load_answers(paths: list[Path]):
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


def _build_index(
    *,
    out: Path,
    setup_path: Path,
    answer_paths: list[Path],
    ocr_text: str,
    slices: dict[str, str],
    telemetry: dict,
    mapped: list,
    candidate: dict | None,
    solved: list | None,
) -> str:
    matched_by = Counter(getattr(item, "matchedBy", None) or "none" for item in mapped)
    slice_nonempty = sum(1 for value in slices.values() if (value or "").strip())
    lines = [
        "# Single-student inspect run",
        "",
        f"- Generated: `{datetime.now(timezone.utc).isoformat()}`",
        f"- Setup: `{setup_path}`",
        f"- Answers: {', '.join(f'`{p}`' for p in answer_paths)}",
        f"- Out: `{out}`",
        "",
        "## Walkthrough (open in order)",
        "",
        "1. `01-ocr.txt` — full OCR text",
        "2. `02-slices.json` + `02-slice-hints.txt` — regex slicer",
        "3. `03-extract-items.json` + `03-telemetry.json` — LLM extract",
        "4. `04-mapped.json` — question↔answer matching (`matchedBy`)",
        "5. `05-item-results/` + `05-candidate-result.json` — per-question marks",
        "6. `llm/` — every LLM/OCR prompt and response",
    ]
    if solved is not None:
        lines.append("7. `06-solutions.json` — model solutions (`--solve`)")
    lines.extend(
        [
            "",
            "## Snapshot",
            "",
            f"- OCR chars: **{len(ocr_text)}**",
            f"- Slices with text: **{slice_nonempty}/{len(slices)}**",
            f"- Extraction telemetry: `{json.dumps(telemetry, ensure_ascii=False)}`",
            f"- matchedBy counts: `{dict(matched_by)}`",
        ]
    )
    if candidate:
        lines.append(
            f"- Score: **{candidate.get('totalAwarded')}/{candidate.get('totalPossible')}**"
        )
    if solved is not None:
        lines.append(f"- Solutions generated: **{len(solved)}**")
    lines.extend(
        [
            "",
            "## Tips",
            "",
            "- If OCR looks wrong, start in `llm/*_ocr_*` and `01-ocr.txt`.",
            "- If work is under the wrong question, compare `02-slices.json` vs `03-extract-items.json` vs `04-mapped.json`.",
            "- If marks feel unfair, open the matching `llm/*_mark_q*_AiMarkingResult_*` prompt/response pair.",
            "",
        ]
    )
    return "\n".join(lines)


async def run_inspect(args: argparse.Namespace) -> Path:
    from app.answer_slicer import build_slice_hints, slice_answer_sheet
    from app.ai_marking import mark_with_ai
    from app.pipeline import _to_item_result, run_homework_extract_stage, run_homework_ocr_stage
    from app.question_answer_mapper import map_questions_to_answers
    from app.schemas import QuestionOnlySetup
    from app.solver import solve_questions
    from app.trace import reset_trace_counter_for_tests, trace_label
    from app.utils import prepare_answer_sheet_ocr_for_extraction, validate_question_only_setup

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
    files = _load_answers(answer_paths)

    print(f"[inspect] OCR ({len(files)} file(s))…")
    with trace_label("ocr"):
        ocr_raw = await run_homework_ocr_stage(files)
    cleaned = prepare_answer_sheet_ocr_for_extraction(ocr_raw.text)
    (out / "01-ocr.txt").write_text(cleaned, encoding="utf-8")
    (out / "01-ocr-raw-text.txt").write_text(ocr_raw.rawText, encoding="utf-8")
    (out / "01-ocr-latex.txt").write_text(ocr_raw.latex, encoding="utf-8")
    _write_json(out / "01-ocr-stems.json", ocr_raw.stems)

    print("[inspect] Regex slice…")
    slices = slice_answer_sheet(cleaned, setup.questions)
    hints = build_slice_hints(slices)
    _write_json(out / "02-slices.json", slices)
    (out / "02-slice-hints.txt").write_text(hints, encoding="utf-8")

    print("[inspect] LLM extract…")
    with trace_label("extract"):
        items, merged_slices, telemetry, cleaned_ocr, slice_hints = (
            await run_homework_extract_stage(setup, cleaned)
        )
    # Prefer extract-stage slices (may match pipeline merge); keep both slicer dump above.
    slices = merged_slices or slices
    (out / "02-cleaned-ocr.txt").write_text(cleaned_ocr or "", encoding="utf-8")
    (out / "02-slice-hints-from-extract.txt").write_text(slice_hints or "", encoding="utf-8")
    _write_json(out / "02-slices.json", slices)
    _write_json(out / "03-extract-items.json", [item.model_dump() for item in items])
    _write_json(out / "03-telemetry.json", telemetry)

    print("[inspect] Map questions…")
    mapped = map_questions_to_answers(setup, items, slices)
    _write_json(out / "04-mapped.json", [item.model_dump() for item in mapped])

    print(f"[inspect] Mark {len(mapped)} question(s)…")
    results = []
    item_dir = out / "05-item-results"
    item_dir.mkdir(parents=True, exist_ok=True)
    for item in mapped:
        marking = await mark_with_ai(item)
        result = _to_item_result(item, marking)
        results.append(result)
        safe = "".join(ch if ch.isalnum() or ch in "-_." else "_" for ch in item.questionNumber)
        _write_json(item_dir / f"q{safe}.json", result.model_dump())

    total_awarded = sum(r.marking.awardedMarks for r in results)
    total_possible = sum(r.marking.totalMarks for r in results)
    candidate = {
        "candidateId": args.candidate_id,
        "candidateName": args.name,
        "totalAwarded": total_awarded,
        "totalPossible": total_possible,
        "items": [r.model_dump() for r in results],
    }
    _write_json(out / "05-candidate-result.json", candidate)

    solved_payload = None
    if args.solve:
        print("[inspect] Solve model answers…")
        solutions = await solve_questions(setup)
        solved_payload = [s.model_dump() for s in solutions]
        _write_json(out / "06-solutions.json", {"items": solved_payload})

    index = _build_index(
        out=out,
        setup_path=setup_path,
        answer_paths=answer_paths,
        ocr_text=cleaned,
        slices=slices,
        telemetry=telemetry,
        mapped=mapped,
        candidate=candidate,
        solved=solved_payload,
    )
    (out / "INDEX.md").write_text(index, encoding="utf-8")
    print(f"[inspect] Done → {out}")
    print(f"[inspect] Score {total_awarded}/{total_possible}. Open INDEX.md first.")
    return out


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Dump OCR → extract → map → mark artifacts for one answer sheet.",
    )
    parser.add_argument("--setup", required=True, help="Path to QuestionOnlySetup JSON (gradingSetup)")
    parser.add_argument(
        "--answer",
        action="append",
        required=True,
        help="Answer sheet PDF/image (repeat for multiple pages/files)",
    )
    parser.add_argument("--out", required=True, help="Output directory for this run")
    parser.add_argument("--name", default="InspectStudent", help="Candidate display name")
    parser.add_argument("--candidate-id", default="inspect-student", help="Candidate id")
    parser.add_argument(
        "--solve",
        action="store_true",
        help="Also run the model solver and write 06-solutions.json",
    )
    args = parser.parse_args()
    asyncio.run(run_inspect(args))


if __name__ == "__main__":
    main()
