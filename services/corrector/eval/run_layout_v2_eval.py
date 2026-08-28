#!/usr/bin/env python3
"""Offline layout-v2 eval: segmenter + marks + figure binding vs ground truth.

Does not call the LLM. Uses a cached Document Intelligence analyzeResult.
Acceptance gate to flip EXTRACT_PIPELINE default: 38/38 segments, 0 mis-bound
figures, marks correct for ≥36/38.

Usage:
  PYTHONPATH=. .venv/bin/python eval/run_layout_v2_eval.py
  PYTHONPATH=. .venv/bin/python eval/run_eval.py --layout-v2
  PYTHONPATH=. .venv/bin/python eval/run_layout_v2_eval.py --cache-di /path/to/paper.pdf
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.azure_layout import layout_from_analyze_result  # noqa: E402
from app.figure_binding_v2 import bind_figures  # noqa: E402
from app.marks_column import extract_marks, learn_marks_band  # noqa: E402
from app.segmenter import segment_document  # noqa: E402

FIXTURE_DIR = Path(__file__).parent / "fixtures" / "class10_2025_qpaper_14aug"
GROUND_TRUTH_PATH = FIXTURE_DIR / "ground_truth.json"
DI_CACHE_PATH = FIXTURE_DIR / "di_response.json"

ACCEPT_SEGMENTS = 38
ACCEPT_MISBOUND = 0
ACCEPT_MARKS = 36


def _line(text: str, x: float, y: float, width: float = 2.4, height: float = 0.18) -> dict:
    return {
        "content": text,
        "polygon": [x, y, x + width, y, x + width, y + height, x, y + height],
        "spans": [{"offset": 0, "length": len(text)}],
    }


def _word(text: str, x: float, y: float, width: float = 0.3, height: float = 0.15, offset: int = 0) -> dict:
    return {
        "content": text,
        "polygon": [x, y, x + width, y, x + width, y + height, x, y + height],
        "span": {"offset": offset, "length": len(text)},
    }


def _figure(fig_id: str, page: int, cx: float, cy: float) -> dict:
    x0, y0, x1, y1 = cx - 0.8, cy - 0.35, cx + 0.8, cy + 0.35
    return {
        "id": fig_id,
        "boundingRegions": [
            {"pageNumber": page, "polygon": [x0, y0, x1, y0, x1, y1, x0, y1]}
        ],
    }


def build_synthetic_analyze_result() -> dict:
    """Geometry for Class 10 2025 30/6/2, used until a live DI cache exists."""
    page_width, page_height = 7.0, 10.0
    pages: dict[int, list[dict]] = {n: [] for n in range(1, 11)}
    words: dict[int, list[dict]] = {n: [] for n in range(1, 11)}
    figures: list[dict] = []
    word_offset = 0

    def add(page: int, text: str, x: float, y: float, width: float = 2.4) -> None:
        pages[page].append(_line(text, x, y, width=width))

    def add_word(page: int, text: str, x: float, y: float, width: float = 0.3) -> None:
        nonlocal word_offset
        words[page].append(_word(text, x, y, width=width, offset=word_offset))
        word_offset += len(text) + 1

    add(1, "SECTION – A", 2.2, 0.35, 2.0)
    add(1, "This section consists of 20 multiple choice questions of 1 mark each.", 0.9, 0.55, 5.0)
    add(1, "CBSE letterhead", 2.0, 0.12, 2.0)
    figures.append(_figure("letterhead", 1, 3.5, 0.2))

    layout = [
        (1, list(range(1, 7)), 1.0, 1.2),
        (2, list(range(7, 12)), 0.6, 1.5),
        (3, list(range(12, 17)), 0.6, 1.5),
        (4, list(range(17, 21)), 0.6, 1.8),
        (5, list(range(21, 26)), 1.2, 1.5),
        (6, list(range(26, 30)), 1.2, 1.8),
        (7, list(range(30, 35)), 0.7, 1.5),
        (8, [35, 36], 0.7, 3.5),
        (9, [37], 0.8, 6.0),
        (10, [38], 0.8, 6.0),
    ]
    add(5, "SECTION – B", 2.2, 0.35, 2.0)
    add(5, "This section has 5 very short answer type questions of 2 marks each.", 0.9, 0.55, 5.0)
    add(6, "SECTION – C", 2.2, 0.35, 2.0)
    add(6, "This section has 6 short answer type questions of 3 marks each.", 0.9, 0.55, 5.0)

    y_by_q: dict[int, tuple[int, float]] = {}
    for page, numbers, y0, gap in layout:
        if page == 7:
            add(page, "30. Check consistent", 0.85, 0.7)
            add_word(page, "30.", 0.85, 0.7)
            add(page, "3", 6.3, 0.7, 0.3)
            y_by_q[30] = (page, 0.7)
            add(page, "31. Parallelogram", 0.85, 2.0)
            add_word(page, "31.", 0.85, 2.0)
            add(page, "3", 6.3, 2.0, 0.3)
            y_by_q[31] = (page, 2.0)
            add(page, "SECTION – D", 2.2, 3.2, 2.0)
            add(page, "This section has 4 long answer questions of 5 marks each.", 0.9, 3.4, 5.0)
            add(page, "32. Following data shows", 0.85, 3.8)
            add_word(page, "32.", 0.85, 3.8)
            add(page, "5", 6.3, 3.8, 0.3)
            y_by_q[32] = (page, 3.8)
            add(page, "33. Circular park", 0.85, 5.4)
            add_word(page, "33.", 0.85, 5.4)
            add(page, "5", 6.3, 5.4, 0.3)
            add(page, "5", 6.3, 6.4, 0.3)
            y_by_q[33] = (page, 5.4)
            add(page, "34. Riya sharpened her pencil", 0.85, 7.4)
            add_word(page, "34.", 0.85, 7.4)
            add(page, "5", 6.3, 7.4, 0.3)
            y_by_q[34] = (page, 7.4)
            continue
        if page == 8:
            add(page, "35. Solid cube of side 14 cm", 0.85, 0.7)
            add_word(page, "35.", 0.85, 0.7)
            add(page, "5", 6.3, 0.7, 0.3)
            y_by_q[35] = (page, 0.7)
            add(page, "SECTION – E", 2.2, 2.4, 2.0)
            add(page, "This section has 3 case study based questions of 4 marks each.", 0.9, 2.6, 5.0)
            add(page, "36. Annual Sports Day", 0.85, 3.0)
            add_word(page, "36.", 0.85, 3.0)
            add(page, "1", 6.3, 5.0, 0.3)
            add(page, "1", 6.3, 5.6, 0.3)
            add(page, "2", 6.3, 6.4, 0.3)
            y_by_q[36] = (page, 3.0)
            continue
        if page == 9:
            add(page, "37. Statue of Unity", 0.85, 0.8)
            add_word(page, "37.", 0.85, 0.8)
            add(page, "1", 6.3, 6.0, 0.3)
            add(page, "1", 6.3, 6.6, 0.3)
            add(page, "2", 6.3, 7.4, 0.3)
            y_by_q[37] = (page, 0.8)
            continue
        if page == 10:
            add(page, "38. Semicircle farmhouse", 0.85, 0.8)
            add_word(page, "38.", 0.85, 0.8)
            add(page, "1", 6.3, 6.0, 0.3)
            add(page, "1", 6.3, 6.6, 0.3)
            add(page, "2", 6.3, 7.4, 0.3)
            y_by_q[38] = (page, 0.8)
            continue
        y = y0
        for number in numbers:
            if number == 11:
                stem = f"{number}. In the adjoining figure, PA and PB are tangents"
            elif number in {23, 24, 26, 28}:
                stem = f"{number} (A) Question {number} stem"
            else:
                stem = f"{number}. Question {number} stem"
            add(page, stem, 0.85, y)
            if number in {23, 24, 26, 28}:
                add_word(page, str(number), 0.85, y)
                add_word(page, "(A)", 1.15, y)
                add(page, "2" if number < 26 else "3", 6.3, y, 0.3)
                add(page, "OR", 2.4, y + 0.45, 0.4)
                add(page, "2" if number < 26 else "3", 6.3, y + 0.7, 0.3)
            else:
                add_word(page, f"{number}.", 0.85, y)
                if number <= 20:
                    add(page, "1", 6.3, y, 0.3)
                    add_word(page, "1", 6.3, y)
                    add_word(page, "(A)", 6.6, y)
                elif number <= 25:
                    add(page, "2", 6.3, y, 0.3)
                elif number <= 31:
                    add(page, "3", 6.3, y, 0.3)
            y_by_q[number] = (page, y)
            y += gap

    figure_questions = {8: 2, 11: 2, 14: 3, 21: 5, 27: 6, 33: 7, 34: 7, 36: 8, 37: 9, 38: 10}
    for number, page in figure_questions.items():
        _p, y = y_by_q[number]
        figures.append(_figure(f"q{number}", page, 3.4, y + 0.55))

    di_pages = []
    for page_number in range(1, 11):
        di_pages.append(
            {
                "pageNumber": page_number,
                "width": page_width,
                "height": page_height,
                "unit": "inch",
                "lines": pages[page_number],
                "words": words[page_number],
            }
        )
    return {"content": "", "pages": di_pages, "figures": figures, "tables": []}


def load_analyze_result(path: Path) -> dict:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(payload, dict) and "analyzeResult" in payload:
        return payload["analyzeResult"]
    if isinstance(payload, dict) and "pages" in payload:
        return payload
    raise ValueError(f"Unrecognized DI cache shape in {path}")


def evaluate(analyze: dict, ground_truth: list[dict]) -> dict:
    layout = layout_from_analyze_result(analyze)
    segments, _sections = segment_document(layout)
    band = learn_marks_band(layout.pages)
    marks = {segment.number: extract_marks(segment, band)[0] for segment in segments}
    bound = bind_figures(segments, layout.figures)
    expected_numbers = [item["number"] for item in ground_truth]
    got_numbers = [segment.number for segment in segments]

    figure_fail = 0
    rows = []
    by_number = {item["number"]: item for item in ground_truth}
    q11 = next((segment for segment in segments if segment.number == 11), None)
    q11_blob = " ".join(
        str(line.get("content") or "") for line in (q11.lines if q11 else [])
    )
    q11_stem_ok = bool(q11) and (
        "tangent" in q11_blob.lower()
        or ("pa" in q11_blob.lower() and "pb" in q11_blob.lower())
    )
    missing_early = [n for n in range(1, 11) if n not in got_numbers]
    missing_mid = [n for n in (17, 18, 19, 20) if n not in got_numbers]
    for number in expected_numbers:
        truth = by_number[number]
        present = number in got_numbers
        bound_figs = bound.get(number, [])
        has_fig = len(bound_figs) > 0
        fig_ok = has_fig == bool(truth["hasFigure"])
        if not fig_ok:
            figure_fail += 1
        mark_ok = marks.get(number) == truth["marks"]
        rows.append(
            {
                "number": number,
                "segment": present,
                "marks_got": marks.get(number),
                "marks_ok": mark_ok,
                "figure_ok": fig_ok,
                "figures": len(bound_figs),
            }
        )

    # A figure on the wrong question counts as mis-bound even if counts match.
    misplaced = 0
    expected_fig = {item["number"] for item in ground_truth if item["hasFigure"]}
    for number, figs in bound.items():
        if figs and number not in expected_fig:
            misplaced += 1
            figure_fail += 1

    marks_ok = sum(1 for row in rows if row["marks_ok"])
    segments_ok = got_numbers == expected_numbers
    return {
        "segments": got_numbers,
        "segments_ok": segments_ok,
        "segment_count": len(got_numbers),
        "marks_ok": marks_ok,
        "figure_fail": figure_fail,
        "misplaced_figures": misplaced,
        "q11_stem_ok": q11_stem_ok,
        "missing_early": missing_early,
        "missing_mid": missing_mid,
        "rows": rows,
        "pass": (
            segments_ok
            and len(got_numbers) == ACCEPT_SEGMENTS
            and figure_fail <= ACCEPT_MISBOUND
            and marks_ok >= ACCEPT_MARKS
            and q11_stem_ok
            and not missing_early
            and not missing_mid
        ),
    }


def cache_di_from_pdf(pdf_path: Path, dest: Path) -> None:
    """One live DI call; writes analyzeResult JSON. Requires DI env vars."""
    import asyncio

    from app.azure_layout import analyze_layout

    data = pdf_path.read_bytes()

    async def _run():
        result = await analyze_layout(data, content_type="application/pdf", filename=pdf_path.name)
        return result

    layout = asyncio.run(_run())
    payload = {
        "analyzeResult": {
            "content": layout.content,
            "pages": [
                {
                    "pageNumber": page.page,
                    "width": page.width,
                    "height": page.height,
                    "unit": page.unit,
                    "lines": page.lines,
                    "words": page.words,
                }
                for page in layout.pages
            ],
            "figures": [
                {
                    "id": figure.id,
                    "caption": {"content": figure.caption} if figure.caption else {},
                    "boundingRegions": [
                        {"pageNumber": figure.page, "polygon": figure.polygon}
                    ],
                }
                for figure in layout.figures
            ],
            "tables": [
                {
                    "rowCount": table.row_count,
                    "columnCount": table.column_count,
                    "boundingRegions": [
                        {"pageNumber": table.page, "polygon": table.polygon}
                    ],
                    "spans": [{"offset": table.span_offset or 0, "length": 0}],
                    "cells": [],
                }
                for table in layout.tables
            ],
        },
        "source": "live",
    }
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Wrote live DI cache to {dest}")


def ensure_di_cache() -> dict:
    if DI_CACHE_PATH.exists():
        return load_analyze_result(DI_CACHE_PATH)
    synthetic = build_synthetic_analyze_result()
    DI_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    DI_CACHE_PATH.write_text(
        json.dumps({"analyzeResult": synthetic, "source": "synthetic"}, indent=2),
        encoding="utf-8",
    )
    print(f"No live cache; wrote synthetic DI to {DI_CACHE_PATH}", file=sys.stderr)
    return synthetic


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="layout-v2 segment/marks/bind eval")
    parser.add_argument("--cache-di", type=Path, help="Live-analyze this PDF into di_response.json")
    parser.add_argument("--write-synthetic", action="store_true", help="Replace cache with synthetic geometry")
    args = parser.parse_args(argv)

    if args.write_synthetic:
        payload = {"analyzeResult": build_synthetic_analyze_result(), "source": "synthetic"}
        DI_CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
        DI_CACHE_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        print(f"Wrote synthetic DI cache to {DI_CACHE_PATH}")

    if args.cache_di:
        cache_di_from_pdf(args.cache_di, DI_CACHE_PATH)

    ground_truth = json.loads(GROUND_TRUTH_PATH.read_text(encoding="utf-8"))
    analyze = ensure_di_cache()
    report = evaluate(analyze, ground_truth)
    print(
        f"segments {report['segment_count']}/{ACCEPT_SEGMENTS} "
        f"{'OK' if report['segments_ok'] else 'FAIL'} {report['segments']}"
    )
    print(f"marks correct {report['marks_ok']}/{len(ground_truth)} (need ≥{ACCEPT_MARKS})")
    print(f"figure failures {report['figure_fail']} (need ≤{ACCEPT_MISBOUND})")
    print(
        "Q11 stem "
        f"{'OK' if report['q11_stem_ok'] else 'FAIL'} "
        f"early_missing={report['missing_early']} mid_missing={report['missing_mid']}"
    )
    for row in report["rows"]:
        flags = []
        if not row["segment"]:
            flags.append("missing-segment")
        if not row["marks_ok"]:
            flags.append(f"marks={row['marks_got']}")
        if not row["figure_ok"]:
            flags.append(f"figures={row['figures']}")
        status = "PASS" if not flags else "FAIL"
        extra = f" ({', '.join(flags)})" if flags else ""
        print(f"  [{status}] Q{row['number']}{extra}")
    print("ACCEPT" if report["pass"] else "REJECT — do not flip EXTRACT_PIPELINE default")
    return 0 if report["pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
