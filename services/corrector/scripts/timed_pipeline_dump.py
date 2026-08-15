"""Timed 5-step diagnostic: preprocess → OCR → clean → slicer → extract."""

from __future__ import annotations

import asyncio
import json
import sys
import time
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from app.answer_extractor import extract_answers
from app.answer_slicer import build_slice_hints, slice_answer_sheet
from app.image_preprocess import preprocess_student_image
from app.llm import get_ocr_config
from app.ocr import _prefer_ocr_text, ocr_single_file
from app.prompts import STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
from app.schemas import ExtractedQuestion, UploadFileMeta
from app.utils import dedupe_text, prepare_answer_sheet_ocr_for_extraction

OUT_DIR = Path(__file__).resolve().parents[1]
DUMP = OUT_DIR / "tmp_timed_pipeline_dump.md"


def _questions() -> list[ExtractedQuestion]:
    qjson = [
        {
            "questionNumber": "1",
            "questionLabel": "Q1",
            "question": (
                "Which sequence do you get when you start to add the Counting "
                "numbers up? Can you give a smaller pictorial explanation? (1)"
            ),
        },
        {
            "questionNumber": "2",
            "questionLabel": "Q2",
            "question": (
                "Can you think of pictorial ways to visualise the sequence of "
                "Powers of 2? Powers of 3? (1)"
            ),
        },
        {
            "questionNumber": "3",
            "questionLabel": "Q3",
            "question": (
                "What happens when you multiply the triangular numbers by 6 and "
                "add 1? Which sequence do you get? Can you explain it with a "
                "picture? (1)"
            ),
        },
        {
            "questionNumber": "4",
            "questionLabel": "Q4",
            "question": (
                "Name the line segments in Figure. Which of the five marked points "
                "are on exactly one of the line segments? Which are on two of the "
                "line segments? (1) [FIG_1]\n\n"
                "The figure shows one broken polyline made of four connected line "
                "segments with five labeled points. Starting at L in the lower left, "
                "a line segment slopes up to M. From M, another segment slopes down "
                "to P. From P, a third segment slopes up to Q near the top center. "
                "From Q, a fourth segment slopes down to R on the right. The labeled "
                "points visible on the polyline are L, M, P, Q, and R, with the "
                "labels placed near their corresponding vertices or endpoints. No "
                "other shapes, markings, arrows, tick marks, shaded regions, or "
                "measurements are shown."
            ),
        },
        {
            "questionNumber": "5",
            "questionLabel": "Q5",
            "question": (
                "How can you find the degree measure of the angle given below using "
                "a protractor? (1)\n\n"
                "The figure shows two straight rays meeting at a single vertex "
                "slightly left of center. One ray extends from the vertex up and to "
                "the right, ending with an arrowhead near the top-right corner. The "
                "other ray extends from the same vertex down and to the right, ending "
                "with an arrowhead near the lower-right area. Around the vertex on "
                "the left side is a large circular angle arc, drawn as a curved loop "
                "that wraps around the outside of the angle, indicating the angle to "
                "be measured with a protractor. No numerical labels or point names "
                "are visible."
            ),
        },
        {
            "questionNumber": "6",
            "questionLabel": "Q6",
            "question": "Draw a line PQ and take a point which does not lie on this line. (1)",
        },
        {
            "questionNumber": "7",
            "questionLabel": "Q7",
            "question": (
                "Where are the angles? Angles in a clock: (2)\n\n"
                "The figure shows two separate analog clock faces drawn side by side, "
                "each as a large circle with minute tick marks around the rim and the "
                "hour numbers printed around the edge. In the left clock, the hands "
                "meet at the center: one hand points straight up toward 12, and the "
                "other points up and to the right, roughly toward 1. In the right "
                "clock, the hands also meet at the center: one hand points straight "
                "up toward 12, and the other points to the right and slightly upward, "
                "roughly toward 2. No extra labels, shading, or angle arcs are visible."
            ),
        },
        {
            "questionNumber": "8",
            "questionLabel": "Q8",
            "question": "Draw angles with the following degree measures: a) 140° b)95°",
        },
    ]
    return [
        ExtractedQuestion(
            questionNumber=q["questionNumber"],
            questionLabel=q["questionLabel"],
            question=q["question"],
            confidence=1.0,
        )
        for q in qjson
    ]


def _highlight_71_81(text: str) -> str:
    hits = []
    if "71" in text:
        hits.append("contains 71")
    if "81" in text:
        hits.append("contains 81")
    if "213" in text:
        hits.append("contains 213")
    if "243" in text:
        hits.append("contains 243")
    return ", ".join(hits) if hits else "no 71/81/213/243"


async def run(page_paths: list[Path]) -> None:
    assert STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT.startswith(
        "YOUR TRAINING KNOWLEDGE OF CORRECT MATHS IS AN ADVERSARY HERE."
    ), "adversary prefix missing from STEM OCR prompt"

    questions = _questions()
    stems = [
        {
            "questionNumber": q.questionNumber,
            "questionLabel": q.questionLabel,
            "question": q.question,
        }
        for q in questions
    ]
    ocr_cfg = get_ocr_config()

    # --- Step 1: Preprocess ---
    prep_paths: list[Path] = []
    prep_metas: list[dict] = []
    page_prep_times: list[float] = []
    t0 = time.perf_counter()
    for i, page_path in enumerate(page_paths, start=1):
        tp = time.perf_counter()
        result = preprocess_student_image(page_path.read_bytes())
        prep_path = OUT_DIR / f"tmp_timed_prep_page{i}.png"
        prep_path.write_bytes(result.png_bytes)
        meta_path = OUT_DIR / f"tmp_timed_prep_page{i}_meta.json"
        meta_path.write_text(json.dumps(result.meta, indent=2), encoding="utf-8")
        elapsed = time.perf_counter() - tp
        page_prep_times.append(elapsed)
        prep_paths.append(prep_path)
        prep_metas.append(result.meta)
        print(f"preprocess page{i}: {elapsed:.3f}s -> {prep_path}", flush=True)
    timings_prep = time.perf_counter() - t0

    # --- Step 2: Raw OCR on preprocessed (skip second preprocess) ---
    page_ocr_times: list[float] = []
    per_file_results = []
    t0 = time.perf_counter()
    for i, prep_path in enumerate(prep_paths, start=1):
        tp = time.perf_counter()
        file = UploadFileMeta(
            filename=prep_path.name,
            content_type="image/png",
            data=prep_path.read_bytes(),
        )
        result = await ocr_single_file(
            file,
            document_type="answer_sheet",
            question_stems=stems,
        )
        elapsed = time.perf_counter() - tp
        page_ocr_times.append(elapsed)
        per_file_results.append(result)
        print(
            f"OCR page{i}: {elapsed:.3f}s conf={result.confidence} "
            f"chars={len(result.text or '')}",
            flush=True,
        )
    timings_ocr = time.perf_counter() - t0

    text_parts: list[str] = []
    for i, ocr in enumerate(per_file_results):
        combined = dedupe_text(
            _prefer_ocr_text(ocr.text, ocr.latex, document_type="answer_sheet")
        )
        text_parts.append(f"File {i + 1}: {prep_paths[i].name}\n{combined}")
    aggregate_raw = "\n\n".join(text_parts)

    # --- Step 3: Clean ---
    t0 = time.perf_counter()
    cleaned = prepare_answer_sheet_ocr_for_extraction(aggregate_raw)
    timings_clean = time.perf_counter() - t0
    print(f"clean: {timings_clean:.3f}s", flush=True)

    # --- Step 4: Slicer ---
    t0 = time.perf_counter()
    slices = slice_answer_sheet(cleaned, questions)
    hints = build_slice_hints(slices)
    timings_slice = time.perf_counter() - t0
    print(
        f"slicer: {timings_slice:.3f}s "
        f"keys={sorted(slices.keys(), key=lambda k: int(k) if k.isdigit() else 999)}",
        flush=True,
    )

    # --- Step 5: Extract ---
    t0 = time.perf_counter()
    extract = await extract_answers(
        cleaned,
        questions,
        slice_hints=hints,
        answer_slices=slices,
    )
    timings_extract = time.perf_counter() - t0
    print(f"extract: {timings_extract:.3f}s items={len(extract.items)}", flush=True)

    total = timings_prep + timings_ocr + timings_clean + timings_slice + timings_extract

    parts: list[str] = []
    parts.append("# Timed 5-step pipeline dump\n\n")
    parts.append("## Question JSON (confirmation)\n\n```json\n")
    parts.append(
        json.dumps(
            [
                {
                    "questionNumber": q.questionNumber,
                    "questionLabel": q.questionLabel,
                    "question": q.question,
                }
                for q in questions
            ],
            indent=2,
            ensure_ascii=False,
        )
    )
    parts.append("\n```\n\n")
    parts.append("## Config\n\n")
    parts.append(f"- OCR deployment: `{ocr_cfg.get('deployment')}`\n")
    parts.append(f"- OCR api_version: `{ocr_cfg.get('api_version')}`\n")
    parts.append(
        "- STEM OCR prompt prefix active: "
        "`YOUR TRAINING KNOWLEDGE OF CORRECT MATHS IS AN ADVERSARY HERE.`\n"
    )
    parts.append(f"- Page1: `{page_paths[0]}`\n")
    parts.append(f"- Page2: `{page_paths[1]}`\n\n")

    parts.append("## Timing table\n\n")
    parts.append("| Step | Seconds |\n|------|--------:|\n")
    parts.append(f"| 1 Preprocess (total) | {timings_prep:.3f} |\n")
    for i, t in enumerate(page_prep_times, start=1):
        parts.append(f"| 1 Preprocess page{i} | {t:.3f} |\n")
    parts.append(f"| 2 Raw OCR (total) | {timings_ocr:.3f} |\n")
    for i, t in enumerate(page_ocr_times, start=1):
        parts.append(f"| 2 Raw OCR page{i} | {t:.3f} |\n")
    parts.append(f"| 3 Clean | {timings_clean:.3f} |\n")
    parts.append(f"| 4 Slicer | {timings_slice:.3f} |\n")
    parts.append(f"| 5 Extract | {timings_extract:.3f} |\n")
    parts.append(f"| **Total** | **{total:.3f}** |\n\n")

    blob = "\n".join(
        [
            aggregate_raw,
            cleaned,
            json.dumps(slices),
            json.dumps([i.model_dump(mode="json") for i in extract.items]),
        ]
    )
    parts.append("## 71/81 highlight\n\n")
    parts.append(f"- Aggregate/clean/slices/extract: {_highlight_71_81(blob)}\n")
    for i, ocr in enumerate(per_file_results, start=1):
        parts.append(
            f"- Raw OCR page{i}: {_highlight_71_81((ocr.text or '') + (ocr.latex or ''))}\n"
        )
    parts.append("\n")

    parts.append("## Step 1 — Preprocess\n\n### Input\n\n")
    for i, p in enumerate(page_paths, start=1):
        parts.append(f"- Page{i}: `{p}` ({p.stat().st_size} bytes)\n")
    parts.append("\n### Output\n\n")
    for i, (prep_path, meta, t) in enumerate(
        zip(prep_paths, prep_metas, page_prep_times), start=1
    ):
        parts.append(
            f"- Page{i}: `{prep_path}` ({prep_path.stat().st_size} bytes) in {t:.3f}s\n"
        )
        parts.append(
            f"  - meta: `{OUT_DIR / f'tmp_timed_prep_page{i}_meta.json'}`\n"
        )
        parts.append(f"  - steps: `{meta.get('steps')}`\n")
    parts.append(f"\n**Step time:** {timings_prep:.3f}s\n")

    parts.append("\n## Step 2 — Raw OCR\n\n### Input\n\n")
    parts.append("- Preprocessed PNGs from step 1\n")
    parts.append("- question stems (same as question JSON above)\n")
    parts.append(
        f"- prompt prefix: `{STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT.splitlines()[0]}`\n"
    )
    parts.append("\n### Output\n")
    for i, (ocr, t) in enumerate(zip(per_file_results, page_ocr_times), start=1):
        parts.append(f"\n#### Page {i} ({t:.3f}s, confidence={ocr.confidence})\n\n")
        parts.append("**text:**\n\n```\n")
        parts.append(ocr.text or "")
        parts.append("\n```\n\n**latex:**\n\n```\n")
        parts.append(ocr.latex or "")
        parts.append("\n```\n")
    parts.append("\n**Aggregate raw OCR:**\n\n```\n")
    parts.append(aggregate_raw)
    parts.append(f"\n```\n\n**Step time:** {timings_ocr:.3f}s\n")

    parts.append("\n## Step 3 — Clean\n\n### Input\n\nAggregate raw OCR from step 2.\n\n")
    parts.append("### Output\n\n```\n")
    parts.append(cleaned)
    parts.append(f"\n```\n\n**Step time:** {timings_clean:.3f}s\n")
    parts.append(f"\n71/81 in cleaned: {_highlight_71_81(cleaned)}\n")

    parts.append("\n## Step 4 — Slicer\n\n### Input\n\nCleaned OCR + question list.\n\n")
    parts.append("### Output — slices\n\n```json\n")
    parts.append(json.dumps(slices, indent=2, ensure_ascii=False))
    parts.append("\n```\n\n### Output — hints\n\n```\n")
    parts.append(hints)
    parts.append(f"\n```\n\n**Step time:** {timings_slice:.3f}s\n")

    parts.append("\n## Step 5 — LLM Extract\n\n### Input\n\n")
    parts.append("Cleaned OCR + questions + answer_slices/hints.\n\n### Output\n\n```json\n")
    parts.append(
        json.dumps(
            {"items": [i.model_dump(mode="json") for i in extract.items]},
            indent=2,
            ensure_ascii=False,
        )
    )
    parts.append(f"\n```\n\n**Step time:** {timings_extract:.3f}s\n")

    DUMP.write_text("".join(parts), encoding="utf-8")
    print(f"Wrote {DUMP}", flush=True)
    print(
        "TIMINGS",
        {
            "preprocess": timings_prep,
            "ocr": timings_ocr,
            "ocr_pages": page_ocr_times,
            "clean": timings_clean,
            "slice": timings_slice,
            "extract": timings_extract,
            "total": total,
        },
        flush=True,
    )
    print(
        "71/81:",
        _highlight_71_81(
            cleaned
            + json.dumps(slices)
            + json.dumps([i.model_dump(mode="json") for i in extract.items])
        ),
        flush=True,
    )


if __name__ == "__main__":
    assets = Path(
        "/Users/ankitkumarsingh/.cursor/projects/"
        "Users-ankitkumarsingh-matheo-updated-4-june/assets"
    )
    if len(sys.argv) >= 3:
        pages = [Path(sys.argv[1]), Path(sys.argv[2])]
    else:
        pages = [
            assets / "Checkp1-b261dbde-d3a0-44cc-a134-d3d479b2a85c.png",
            assets / "Checkp2-e72a656e-60ff-4c94-aee1-186d5cca0f89.png",
        ]
    asyncio.run(run(pages))
