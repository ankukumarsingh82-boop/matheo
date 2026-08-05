"""Head-to-head: our scanner replica vs the phone Doc Scanner app.

Both arms start from the *same* two raw captures. The replica runs them through
``preprocess_student_image``; the reference arm is the Doc Scanner app's own
export of those captures. Each trial sends both pages in one stem-grounded
gpt-5.4-mini call, exactly as production does.

Scoring is per value rather than per section: the powers-of-3 column is parsed
as a table so each cell is judged against the row it belongs to, which avoids
the substring false-positives a flat "is 71 anywhere in the text" check gives.

Usage::

    python scripts/scanner_vs_docscanner.py --runs 10
"""

from __future__ import annotations

import argparse
import asyncio
import json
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
PAGE1_RAW = ASSETS / "Checkp1-8cc577bd-df59-49c9-baaf-bf1f4ad3b027.png"
PAGE2_RAW = ASSETS / "Checkp2-e201b113-b590-4163-b71c-dfb2637900f4.png"
PAGE1_DOCSCAN = ASSETS / "image-feeff252-74d0-4b7f-971c-022f87a93579.png"
PAGE2_DOCSCAN = ASSETS / "image-a3728c44-9b47-444c-bee6-c38db8094115.png"

OUT_DIR = _ROOT
DUMP = OUT_DIR / "tmp_scanner_vs_docscanner.md"
RAW_JSON = OUT_DIR / "tmp_scanner_vs_docscanner.json"

ARMS = {
    "replica": {"pages": [PAGE1_RAW, PAGE2_RAW], "preprocess": True},
    "docscanner": {"pages": [PAGE1_DOCSCAN, PAGE2_DOCSCAN], "preprocess": False},
}

# The student's actual ink, wrong maths included.
POWERS_TABLE = {
    "2": "3",
    "4": "9",
    "8": "27",
    "16": "71",
    "32": "213",
    "64": "639",
    "128": "1917",
    "256": "5278",
}
CHECK_ORDER = [
    *(f"pow3[{k}]" for k in POWERS_TABLE),
    "Ans5 = 105",
    "Ans6 = 180",
    "Ans7b = 30",
    "Ans7b = 60",
    "Ans8 = 140",
    "Ans8 = 95",
]


def build_arm(name: str) -> tuple[list[UploadFileMeta], list[dict]]:
    spec = ARMS[name]
    files: list[UploadFileMeta] = []
    metas: list[dict] = []
    for index, path in enumerate(spec["pages"], start=1):
        raw = path.read_bytes()
        if spec["preprocess"]:
            result = preprocess_student_image(raw)
            data, meta = result.png_bytes, dict(result.meta)
        else:
            data, meta = raw, {"steps": ["none"]}
        out_path = OUT_DIR / f"tmp_cmp_{name}_page{index}.png"
        out_path.write_bytes(data)
        meta["arm"] = name
        meta["source"] = str(path)
        meta["path"] = str(out_path)
        files.append(
            UploadFileMeta(filename=out_path.name, content_type="image/png", data=data)
        )
        metas.append(meta)
    return files, metas


async def ocr_pages_together(
    files: list[UploadFileMeta],
    stems: list[dict],
    *,
    attempts: int = 3,
) -> OcrFileResult:
    config = get_ocr_config()
    url = f"{config['endpoint']}/openai/v1/responses?api-version={config['api_version']}"
    content: list[dict] = [{"type": "input_text", "text": build_answer_sheet_ocr_prompt(stems)}]
    for file in files:
        content.append(_build_content_part(file))
    body = {
        "model": config["deployment"],
        "input": [{"role": "user", "content": content}],
        "text": {"format": {"type": "json_object"}},
    }
    headers = {"api-key": config["api_key"], "Content-Type": "application/json"}
    timeout = httpx.Timeout(max(config["timeout_ms"] / 1000, 120.0))

    last_error: Exception | None = None
    for attempt in range(1, attempts + 1):
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                response = await client.post(url, headers=headers, json=body)
                response.raise_for_status()
                return _parse_ocr_response(response.json())
        except Exception as exc:  # noqa: BLE001 — a flaky call must not lose the run
            last_error = exc
            print(f"    retry {attempt}/{attempts} after {type(exc).__name__}", flush=True)
            await asyncio.sleep(2.0 * attempt)
    raise RuntimeError(f"OCR failed after {attempts} attempts") from last_error


def _strip_diagrams(blob: str) -> str:
    return re.sub(r"\[DIAGRAM\].*?\[/DIAGRAM\]", " ", blob, flags=re.S | re.I)


def _parse_powers_table(blob: str) -> dict[str, str]:
    """Map each power-of-2 row label to the power-of-3 value written beside it.

    Two layouts show up in practice: one line per row ("16    71"), and the two
    columns transcribed one after the other (all eight powers of 2, then all
    eight powers of 3). Both are faithful readings of the sheet, so both are
    parsed rather than scored as a miss.
    """
    text = _strip_diagrams(blob)

    row_pairs: dict[str, str] = {}
    for line in text.splitlines():
        match = re.match(r"^\s*\|?\s*(2|4|8|16|32|64|128|256)\s*[|\t ]\s*(\d+)\s*\|?\s*$", line)
        if match and match.group(1) not in row_pairs:
            row_pairs[match.group(1)] = match.group(2)
    if len(row_pairs) >= 4:
        return row_pairs

    numbers = [
        stripped
        for line in text.splitlines()
        if re.fullmatch(r"\d+", (stripped := line.strip().strip("|").strip()))
    ]
    keys = list(POWERS_TABLE)
    for start in range(max(0, len(numbers) - 15)):
        if numbers[start : start + 8] == keys:
            values = numbers[start + 8 : start + 16]
            if len(values) == 8:
                return dict(zip(keys, values))
    return row_pairs


def _ans5_line(blob: str) -> str:
    for line in _strip_diagrams(blob).splitlines():
        if re.search(r"angle\s+was", line, re.I):
            return line.strip()
    return ""


def _ans7b_window(blob: str) -> str:
    lines = _strip_diagrams(blob).splitlines()
    for index, line in enumerate(lines):
        if re.search(r"7\s*b", line, re.I):
            return "\n".join(lines[index : index + 3])
    return ""


def _score(ocr: OcrFileResult) -> tuple[dict[str, bool], dict[str, str]]:
    blob = (ocr.text or "") + "\n" + (ocr.latex or "")
    table = _parse_powers_table(blob)
    ans5 = _ans5_line(blob)
    # Ans 6's 180 lives in the diagram caption, so search the whole blob — but
    # never credit a 180 that bled into the Ans 5 answer line.
    without_ans5 = blob.replace(ans5, " ") if ans5 else blob
    ans7b = _ans7b_window(blob)

    checks: dict[str, bool] = {}
    for power, expected in POWERS_TABLE.items():
        checks[f"pow3[{power}]"] = table.get(power) == expected
    checks["Ans5 = 105"] = bool(re.search(r"\b105\b", ans5))
    checks["Ans6 = 180"] = bool(re.search(r"\b180\b", without_ans5))
    checks["Ans7b = 30"] = bool(re.search(r"\b30\b", ans7b))
    checks["Ans7b = 60"] = bool(re.search(r"\b60\b", ans7b))
    checks["Ans8 = 140"] = bool(re.search(r"\b140\b", blob))
    checks["Ans8 = 95"] = bool(re.search(r"\b95\b", blob))

    detail = {
        "row16": table.get("16", "(missing)"),
        "table": json.dumps(table, separators=(",", ":")),
        "ans5": ans5 or "(none)",
        "confidence": str(ocr.confidence),
    }
    return checks, detail


async def run(runs: int) -> None:
    for name in ARMS:
        for path in ARMS[name]["pages"]:
            if not path.is_file():
                raise FileNotFoundError(path)

    prepared = {}
    for name in ARMS:
        files, metas = build_arm(name)
        prepared[name] = files
        for meta in metas:
            print(f"{name}: {meta['path']} steps={meta.get('steps')}", flush=True)

    stems = question_stems_for_ocr(_questions())
    records: list[dict] = []

    for trial in range(1, runs + 1):
        for name in ARMS:
            started = time.perf_counter()
            try:
                ocr = await ocr_pages_together(prepared[name], stems)
            except Exception as exc:  # noqa: BLE001
                print(f"trial {trial:2d} {name:11s} FAILED: {exc}", flush=True)
                continue
            seconds = time.perf_counter() - started
            checks, detail = _score(ocr)
            hits = sum(checks.values())
            records.append(
                {
                    "arm": name,
                    "trial": trial,
                    "seconds": seconds,
                    "checks": checks,
                    "detail": detail,
                    "text": ocr.text or "",
                    "latex": ocr.latex or "",
                }
            )
            # Persist as we go: a late timeout must not throw away earlier trials.
            RAW_JSON.write_text(json.dumps(records, indent=2), encoding="utf-8")
            print(
                f"trial {trial:2d} {name:11s} {hits:2d}/{len(checks)} "
                f"{seconds:5.1f}s conf={detail['confidence']:>5} "
                f"row16={detail['row16']:>8} "
                f"misses={[k for k, v in checks.items() if not v]}",
                flush=True,
            )

    parts: list[str] = ["# Scanner replica vs Doc Scanner app\n\n"]
    config = get_ocr_config()
    parts.append(f"- Model: `{config['deployment']}`\n- Trials per arm: {runs}\n")
    parts.append(f"- Both arms start from the same raw captures\n\n")

    counts = {name: sum(1 for r in records if r["arm"] == name) for name in ARMS}
    parts.append("## Per-check hit rate\n\n| Check | replica | docscanner |\n|---|---|---|\n")
    for label in CHECK_ORDER:
        cells = []
        for name in ARMS:
            hits = sum(1 for r in records if r["arm"] == name and r["checks"][label])
            cells.append(f"{hits}/{counts[name]}")
        parts.append(f"| {label} | " + " | ".join(cells) + " |\n")

    parts.append("\n## Per-trial totals\n\n| Trial | replica | docscanner |\n|---|---|---|\n")
    for trial in range(1, runs + 1):
        cells = []
        for name in ARMS:
            rec = next(
                (r for r in records if r["arm"] == name and r["trial"] == trial), None
            )
            cells.append(str(sum(rec["checks"].values())) if rec else "-")
        parts.append(f"| {trial} | " + " | ".join(cells) + " |\n")

    parts.append("\n## Focus values per trial\n\n")
    parts.append("| Trial | arm | row16 | Ans5 line |\n|---|---|---|---|\n")
    for rec in records:
        parts.append(
            f"| {rec['trial']} | {rec['arm']} | {rec['detail']['row16']} | {rec['detail']['ans5']} |\n"
        )

    parts.append("\n## Raw OCR per trial\n\n")
    for rec in records:
        parts.append(
            f"### {rec['arm']} trial {rec['trial']} "
            f"({rec['seconds']:.1f}s, conf={rec['detail']['confidence']})\n\n"
        )
        parts.append(f"- table: `{rec['detail']['table']}`\n\n```\n{rec['text']}\n```\n\n")

    DUMP.write_text("".join(parts), encoding="utf-8")
    print(f"Wrote {DUMP}\nWrote {RAW_JSON}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--runs", type=int, default=10)
    args = parser.parse_args()
    asyncio.run(run(args.runs))
