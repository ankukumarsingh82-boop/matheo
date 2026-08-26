#!/usr/bin/env python3
"""Golden evaluation harness for worksheet question extraction."""

from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from eval.metrics import body_similarity, count_accuracy  # noqa: E402
from app.utils import prepare_question_paper_ocr_for_extraction  # noqa: E402

GOLDEN_DIR = Path(__file__).parent / "golden"


def evaluate_offline(case: dict) -> dict[str, float]:
    ocr = case["ocr"]
    prepared = prepare_question_paper_ocr_for_extraction(ocr)
    scores: dict[str, float] = {}
    scores["ocr_prepared_nonempty"] = 1.0 if prepared.strip() else 0.0
    scores["ocr_no_file_wrapper"] = 1.0 if "File 1:" not in prepared else 0.0
    asserts = case.get("assert_offline") or {}
    if asserts.get("has_diagram_blocks"):
        scores["has_diagram_blocks"] = (
            1.0 if "[DIAGRAM]" in prepared.upper() and "[/DIAGRAM]" in prepared.upper() else 0.0
        )
    if asserts.get("has_q2_draw"):
        scores["has_q2_draw"] = (
            1.0 if "draw a quadrilateral" in prepared.lower() else 0.0
        )
    if asserts.get("has_q1_stem"):
        scores["has_q1_stem"] = (
            1.0 if "find all the other angles" in prepared.lower() else 0.0
        )
    if asserts.get("q1_diagram_parts"):
        from app.diagram_generator import collect_diagram_parts_from_text
        from app.utils import split_ocr_top_level_questions

        slices = dict(split_ocr_top_level_questions(prepared))
        q1 = slices.get("1", "")
        parts = collect_diagram_parts_from_text(q1)
        expected = int(asserts["q1_diagram_parts"])
        scores["q1_diagram_parts"] = 1.0 if len(parts) >= expected else len(parts) / max(expected, 1)
    return scores


async def evaluate_llm(case: dict) -> dict[str, float]:
    from app.question_extractor import extract_questions

    result = await extract_questions(case["ocr"])
    items = result.items
    expected = case.get("expected_questions", [])
    scores: dict[str, float] = {}

    if expected:
        first = expected[0]
        min_count = first.get("min_count", len(expected))
        max_count = first.get("max_count", len(expected))
        scores["question_count"] = count_accuracy(len(items), min_count, max_count)

    for index, spec in enumerate(expected):
        if index >= len(items):
            scores[f"item_{index}_present"] = 0.0
            continue
        item = items[index]
        scores[f"item_{index}_present"] = 1.0
        haystack = f"{item.question or ''}\n{item.passage or ''}"
        for fragment in spec.get("body_contains", []):
            key = f"item_{index}_contains_{fragment[:12]}"
            scores[key] = body_similarity(item.question, fragment)
        for fragment in spec.get("any_body_or_passage_contains", []):
            key = f"item_{index}_any_{fragment[:12]}"
            scores[key] = 1.0 if fragment.lower() in haystack.lower() else body_similarity(haystack, fragment)
        if spec.get("requires_passage"):
            scores[f"item_{index}_passage"] = 1.0 if item.passage else 0.0
        if spec.get("question_type") == "mcq":
            option_hits = item.question.count("\\qquad") + item.question.count("(A)")
            scores[f"item_{index}_mcq_options"] = 1.0 if option_hits >= 2 else 0.5

    if items:
        preserved = sum(1 for item in items if item.originalQuestionNumber)
        scores["original_number_preserved"] = preserved / len(items)
        # Coverage for this fixture: stem + draw question somewhere in extract
        joined = "\n".join(
            f"{item.passage or ''}\n{item.question or ''}" for item in items
        ).lower()
        if case.get("name") == "rectangles_geometry":
            scores["stem_present"] = (
                1.0 if "find all the other angles" in joined else 0.0
            )
            scores["q2_present"] = (
                1.0 if "draw a quadrilateral" in joined or "8 cm" in joined else 0.0
            )

    return scores


async def run_case(path: Path, use_llm: bool) -> tuple[str, dict[str, float]]:
    case = json.loads(path.read_text(encoding="utf-8"))
    scores = evaluate_offline(case)
    if use_llm:
        try:
            llm_scores = await evaluate_llm(case)
            scores.update(llm_scores)
        except Exception as exc:
            scores["llm_error"] = 0.0
            print(f"  LLM eval skipped/failed: {exc}", file=sys.stderr)
    return case.get("name", path.stem), scores


async def main() -> int:
    cases = sorted(GOLDEN_DIR.glob("*.json"))
    if not cases:
        print("No golden cases found.", file=sys.stderr)
        return 1

    use_llm = bool(os.getenv("AZURE_OPENAI_API_KEY") or os.getenv("OPENAI_API_KEY"))
    print(f"Running {len(cases)} golden case(s) — LLM eval: {'on' if use_llm else 'off (set AZURE_OPENAI_API_KEY)'}")

    all_scores: list[float] = []
    failed = False

    for path in cases:
        name, scores = await run_case(path, use_llm=use_llm)
        avg = sum(scores.values()) / max(len(scores), 1)
        all_scores.append(avg)
        status = "PASS" if avg >= 0.75 else "FAIL"
        if status == "FAIL":
            failed = True
        print(f"[{status}] {name}: avg={avg:.2f} ({', '.join(f'{k}={v:.2f}' for k, v in scores.items())})")

    overall = sum(all_scores) / len(all_scores)
    print(f"\nOverall score: {overall:.2f}")
    return 1 if failed else 0


if __name__ == "__main__":
    if "--layout-v2" in sys.argv:
        from eval.run_layout_v2_eval import main as layout_v2_main

        args = [arg for arg in sys.argv[1:] if arg != "--layout-v2"]
        raise SystemExit(layout_v2_main(args))
    raise SystemExit(asyncio.run(main()))
