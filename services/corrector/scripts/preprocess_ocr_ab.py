"""A/B check for student-photo preprocessing (4-arm design).

Arms
----
- original_960      real upload JPEGs, untouched, both pages in one call
- original_768      chat-downscale PNGs, untouched, both pages in one call
- balanced_960      real upload + new preprocess, both pages in one call
- page1_alone_960   real upload page 1 only (isolates cross-page 180° bleed)

Usage::

    PYTHONPATH=. python scripts/preprocess_ocr_ab.py --ocr --runs 3
"""

from __future__ import annotations

import argparse
import asyncio
import re
import sys
import time
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import httpx

from app.image_preprocess import preprocess_student_image
from app.llm import get_ocr_config
from app.ocr import (
    _build_content_part,
    _parse_ocr_response,
    build_answer_sheet_ocr_prompt,
    question_stems_for_ocr,
)
from app.schemas import OcrFileResult, UploadFileMeta

from timed_pipeline_dump import _questions

ASSETS = Path(
    "/Users/ankitkumarsingh/.cursor/projects/"
    "Users-ankitkumarsingh-matheo-updated-4-june/assets"
)
UPLOAD_DIR = Path(
    "/Users/ankitkumarsingh/matheo updated 4 june/matheo/server/uploads/"
    "student-submissions/ddeec6b4-b095-4b3e-9fdb-3a71f9de4286/"
    "356f6db0-1b00-4dd6-bb95-afad06057b0f/"
    "64dece70-3e17-43ef-881d-304b7f906eb6"
)

PAGE1_960 = UPLOAD_DIR / "1785659520467-0-Studentanswer_p1.jpeg"
PAGE2_960 = UPLOAD_DIR / "1785659520468-1-Student1answerp2.jpeg"
PAGE1_768 = ASSETS / "Checkp1-7b6b1c0e-0701-404d-b8a4-d93a2eefc64e.png"
PAGE2_768 = ASSETS / "Checkp2-1ac94ff2-ad3b-4abf-9d0f-f75b8087db2f.png"

# Raw captures the phone document scanner was pointed at, and its own output.
PAGE1_RAW = ASSETS / "Checkp1-8cc577bd-df59-49c9-baaf-bf1f4ad3b027.png"
PAGE2_RAW = ASSETS / "Checkp2-e201b113-b590-4163-b71c-dfb2637900f4.png"
PAGE1_DOCSCAN = ASSETS / "image-feeff252-74d0-4b7f-971c-022f87a93579.png"
PAGE2_DOCSCAN = ASSETS / "image-a3728c44-9b47-444c-bee6-c38db8094115.png"

OUT_DIR = _ROOT
DUMP = OUT_DIR / "tmp_preprocess_ab_dump.md"

# Six checks — 95° excluded (rotated in-diagram label; model/prompt issue).
GROUND_TRUTH = {
    "p1 powers-of-3 71": ["71"],
    "p1 powers-of-3 rest": ["3", "9", "27", "213", "639", "1917", "5278"],
    "p1 Ans5 105": ["105"],
    "p2 Ans6 180": ["180"],
    "p2 Ans7b 30/60": ["30", "60"],
    "p2 Ans8 140": ["140"],
}

PAGE1_ONLY_CHECKS = {
    "p1 powers-of-3 71",
    "p1 powers-of-3 rest",
    "p1 Ans5 105",
}

ARM_SPECS: dict[str, dict] = {
    "original_960": {
        "pages": [PAGE1_960, PAGE2_960],
        "preprocess": False,
        "page1_only": False,
    },
    "original_768": {
        "pages": [PAGE1_768, PAGE2_768],
        "preprocess": False,
        "page1_only": False,
    },
    "balanced_960": {
        "pages": [PAGE1_960, PAGE2_960],
        "preprocess": True,
        "page1_only": False,
    },
    "page1_alone_960": {
        "pages": [PAGE1_960],
        "preprocess": False,
        "page1_only": True,
    },
    # Doc-scanner replication: same raw captures the scanner was given.
    "raw_capture": {
        "pages": [PAGE1_RAW, PAGE2_RAW],
        "preprocess": False,
        "page1_only": False,
    },
    "scanner_replica": {
        "pages": [PAGE1_RAW, PAGE2_RAW],
        "preprocess": True,
        "page1_only": False,
    },
    "docscanner_app": {
        "pages": [PAGE1_DOCSCAN, PAGE2_DOCSCAN],
        "preprocess": False,
        "page1_only": False,
    },
}


def build_variant(name: str) -> tuple[list[UploadFileMeta], list[dict]]:
    spec = ARM_SPECS[name]
    files: list[UploadFileMeta] = []
    metas: list[dict] = []
    for index, path in enumerate(spec["pages"], start=1):
        raw = path.read_bytes()
        if spec["preprocess"]:
            result = preprocess_student_image(raw)
            data, meta = result.png_bytes, dict(result.meta)
        else:
            data, meta = raw, {"variant": name, "steps": ["none"]}
        meta["variant"] = name
        meta["source"] = str(path)
        out_path = OUT_DIR / f"tmp_ab_{name}_page{index}.png"
        # Keep original bytes for untouched JPEGs so we don't re-encode;
        # still write a .png sibling for visual inspection when preprocessed,
        # otherwise write the raw bytes with the source suffix.
        if spec["preprocess"] or path.suffix.lower() == ".png":
            out_path.write_bytes(data)
            content_type = "image/png"
            filename = out_path.name
        else:
            out_path = OUT_DIR / f"tmp_ab_{name}_page{index}{path.suffix.lower()}"
            out_path.write_bytes(data)
            content_type = "image/jpeg" if path.suffix.lower() in {".jpg", ".jpeg"} else "image/png"
            filename = out_path.name
        meta["path"] = str(out_path)
        files.append(UploadFileMeta(filename=filename, content_type=content_type, data=data))
        metas.append(meta)
    return files, metas


async def ocr_pages_together(
    files: list[UploadFileMeta],
    stems: list[dict],
) -> OcrFileResult:
    """One answer-sheet OCR request carrying every page image."""
    config = get_ocr_config()
    url = f"{config['endpoint']}/openai/v1/responses?api-version={config['api_version']}"
    prompt = build_answer_sheet_ocr_prompt(stems)

    content: list[dict] = [{"type": "input_text", "text": prompt}]
    for file in files:
        content.append(_build_content_part(file))

    body = {
        "model": config["deployment"],
        "input": [{"role": "user", "content": content}],
        "text": {"format": {"type": "json_object"}},
    }
    headers = {"api-key": config["api_key"], "Content-Type": "application/json"}

    async with httpx.AsyncClient(timeout=httpx.Timeout(config["timeout_ms"] / 1000)) as client:
        response = await client.post(url, headers=headers, json=body)
        response.raise_for_status()
        return _parse_ocr_response(response.json())


def _ans5_answer_text(blob: str) -> str | None:
    """Return the Ans 5 answer-line text, ignoring [DIAGRAM] captions."""
    without_diagrams = re.sub(r"\[DIAGRAM\].*?\[/DIAGRAM\]", "", blob, flags=re.S | re.I)
    for line in without_diagrams.splitlines():
        if re.search(r"angle\s+was", line, re.I):
            return line.strip()
    return None


def _row16_powers3(blob: str) -> str | None:
    """Return the powers-of-3 value on the '16' row if present."""
    for line in blob.splitlines():
        m = re.match(r"^\s*16[\s\t]+(\d+)", line)
        if m:
            return m.group(1)
    return None


def _score(ocr: OcrFileResult, *, page1_only: bool) -> dict[str, bool]:
    blob = (ocr.text or "") + "\n" + (ocr.latex or "")
    checks = PAGE1_ONLY_CHECKS if page1_only else set(GROUND_TRUTH)
    score: dict[str, bool] = {}
    for label, tokens in GROUND_TRUTH.items():
        if label not in checks:
            continue
        if label == "p1 Ans5 105":
            ans5 = _ans5_answer_text(blob) or ""
            # Require 105 on the answer line itself — diagram caption alone is a false pass.
            score[label] = "105" in ans5 and "180" not in ans5 and "150" not in ans5
        elif label == "p1 powers-of-3 71":
            row = _row16_powers3(blob)
            score[label] = row == "71" if row is not None else ("71" in blob and "81" not in blob)
        else:
            score[label] = all(t in blob for t in tokens)
    return score


def _focus_extract(ocr: OcrFileResult) -> dict[str, str]:
    blob = (ocr.text or "") + "\n" + (ocr.latex or "")
    return {
        "row16": _row16_powers3(blob) or "(not found)",
        "ans5": _ans5_answer_text(blob) or "(none)",
        "count71": str((ocr.text or "").count("71")),
        "count81": str((ocr.text or "").count("81")),
    }


async def run(*, do_ocr: bool, runs: int, variants: list[str]) -> None:
    for name in variants:
        for path in ARM_SPECS[name]["pages"]:
            if not path.is_file():
                raise FileNotFoundError(path)

    prepared: dict[str, tuple[list[UploadFileMeta], list[dict]]] = {}
    for name in variants:
        files, metas = build_variant(name)
        prepared[name] = (files, metas)
        for meta in metas:
            print(f"{name}: {meta['path']} steps={meta.get('steps')}", flush=True)

    if not do_ocr:
        print("images only (pass --ocr to run the OCR comparison)", flush=True)
        return

    stems = question_stems_for_ocr(_questions())
    results: dict[str, list[tuple[OcrFileResult, float, dict[str, bool], dict[str, str]]]] = {
        name: [] for name in variants
    }

    for trial in range(1, runs + 1):
        for name in variants:
            files, _ = prepared[name]
            page1_only = bool(ARM_SPECS[name]["page1_only"])
            started = time.perf_counter()
            ocr = await ocr_pages_together(files, stems)
            seconds = time.perf_counter() - started
            score = _score(ocr, page1_only=page1_only)
            focus = _focus_extract(ocr)
            results[name].append((ocr, seconds, score, focus))
            hits = sum(score.values())
            print(
                f"trial {trial} {name}: {hits}/{len(score)} "
                f"conf={ocr.confidence} {seconds:.1f}s "
                f"row16={focus['row16']} ans5={focus['ans5']!r} "
                f"misses={[k for k, v in score.items() if not v]}",
                flush=True,
            )

    parts: list[str] = ["# Preprocess A/B — 4-arm (960 vs 768 + page1 alone)\n\n"]
    config = get_ocr_config()
    parts.append(f"- Model: `{config['deployment']}` (api {config['api_version']})\n")
    parts.append(f"- Runs per variant: {runs}\n")
    parts.append(f"- Page1 960: `{PAGE1_960}`\n- Page2 960: `{PAGE2_960}`\n")
    parts.append(f"- Page1 768: `{PAGE1_768}`\n- Page2 768: `{PAGE2_768}`\n")
    parts.append("- Scoring: 6 ground-truth checks; **95° excluded**; Ans5 requires 105 on answer line\n\n")

    parts.append("## Score summary (checks hit per run)\n\n")
    header = " | ".join(f"run {i}" for i in range(1, runs + 1))
    parts.append(f"| Variant | {header} | total |\n")
    parts.append("|---|" + "---|" * runs + "---|\n")
    for name in variants:
        cells = [str(sum(score.values())) for _, _, score, _ in results[name]]
        n_checks = len(results[name][0][2]) if results[name] else len(GROUND_TRUTH)
        total = sum(int(c) for c in cells)
        parts.append(f"| {name} | {' | '.join(cells)} | {total}/{runs * n_checks} |\n")

    parts.append("\n## Focus: 71 vs 81 and Ans5 105 vs 180\n\n")
    parts.append("| Variant | run | row16 | Ans5 answer line |\n")
    parts.append("|---|---|---|---|\n")
    for name in variants:
        for index, (_, _, _, focus) in enumerate(results[name], start=1):
            parts.append(
                f"| {name} | {index} | {focus['row16']} | {focus['ans5']} |\n"
            )

    parts.append("\n## Per-check hit rate\n\n")
    parts.append("| Check | " + " | ".join(variants) + " |\n")
    parts.append("|---|" + "---|" * len(variants) + "\n")
    for label in GROUND_TRUTH:
        cells = []
        for name in variants:
            page1_only = bool(ARM_SPECS[name]["page1_only"])
            if page1_only and label not in PAGE1_ONLY_CHECKS:
                cells.append("n/a")
                continue
            hits = sum(1 for _, _, score, _ in results[name] if score.get(label))
            cells.append(f"{hits}/{runs}")
        parts.append(f"| {label} | " + " | ".join(cells) + " |\n")
    parts.append("\n")

    for name in variants:
        _, metas = prepared[name]
        parts.append(f"## Variant: {name}\n\n")
        for meta in metas:
            parts.append(f"- `{meta['path']}` steps={meta.get('steps')} source=`{meta.get('source')}`\n")
        parts.append("\n")
        for index, (ocr, seconds, score, focus) in enumerate(results[name], start=1):
            parts.append(f"### Run {index} ({seconds:.1f}s, confidence={ocr.confidence})\n\n")
            parts.append(f"- focus row16=`{focus['row16']}` ans5=`{focus['ans5']}`\n")
            for label, ok in score.items():
                parts.append(f"- {label}: {'OK' if ok else 'MISS'}\n")
            parts.append("\n```\n")
            parts.append(ocr.text or "")
            parts.append("\n```\n\n")

    DUMP.write_text("".join(parts), encoding="utf-8")
    print(f"Wrote {DUMP}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--ocr", action="store_true", help="run the OCR calls")
    parser.add_argument("--runs", type=int, default=1, help="repeats per variant")
    parser.add_argument(
        "--variants",
        nargs="+",
        default=list(ARM_SPECS.keys()),
        choices=list(ARM_SPECS.keys()),
    )
    args = parser.parse_args()
    asyncio.run(run(do_ocr=args.ocr, runs=args.runs, variants=args.variants))
