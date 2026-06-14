#!/usr/bin/env python3
"""
Class 12 mastery OCR extractor.

Builds two separate artifacts from the provided PDFs:
1) chapter notes / content from Class12MathsNotes.pdf
2) practice problems from the chapter PDFs (+ note-PDF fallback chapters)

Outputs:
- server/src/common/curriculum/concept-content/class12-ocr-notes.generated.json
- scripts/ncert-pdf-extract/output/from_ocr/grade-12.problems.json
- scripts/ncert-pdf-extract/output/from_ocr/grade-12.report.json

Primary sources:
- Class12MathsNotes.pdf for chapter notes/content
- the provided chapter PDFs for chapter practice problems

Fallback source:
- scripts/ncert-pdf-extract/output/from_mmd/grade-12.problems.json only for
  Class 12 chapters that do not have a dedicated chapter PDF in this repo

This stays local/offline except for Tesseract language data, which is expected
to be present under tools/tessdata/eng.traineddata.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

import fitz
import pytesseract
from PIL import Image


REPO_ROOT = Path(__file__).resolve().parents[2]
NOTES_PDF = REPO_ROOT / "Class12MathsNotes.pdf"
TESSDATA_DIR = REPO_ROOT / "tools" / "tessdata"
OCR_OUTPUT_DIR = REPO_ROOT / "scripts" / "class12-mastery" / "output"
NOTES_PAGE_CACHE_PATH = OCR_OUTPUT_DIR / "class12-notes-pages.ocr.json"
CHAPTER_PAGE_CACHE_PATH = OCR_OUTPUT_DIR / "class12-chapter-pages.ocr.json"
NOTES_JSON_PATH = (
    REPO_ROOT
    / "server"
    / "src"
    / "common"
    / "curriculum"
    / "concept-content"
    / "class12-ocr-notes.generated.json"
)
PROBLEMS_JSON_PATH = (
    REPO_ROOT
    / "scripts"
    / "ncert-pdf-extract"
    / "output"
    / "from_ocr"
    / "grade-12.problems.json"
)
REPORT_JSON_PATH = (
    REPO_ROOT
    / "scripts"
    / "ncert-pdf-extract"
    / "output"
    / "from_ocr"
    / "grade-12.report.json"
)
MMD_GRADE12_PROBLEMS_PATH = (
    REPO_ROOT
    / "scripts"
    / "ncert-pdf-extract"
    / "output"
    / "from_mmd"
    / "grade-12.problems.json"
)

# Human-reviewed page map from the provided Class12MathsNotes.pdf.
NOTES_SEGMENTS = [
    {
        "chapterCode": "C12-CH01-RELATIONS-FUNCTIONS-II",
        "chapterNumber": 1,
        "title": "Relations and Functions",
        "pages": [1, 2],
    },
    {
        "chapterCode": "C12-CH02-INV-TRIG",
        "chapterNumber": 2,
        "title": "Inverse Trigonometric Functions",
        "pages": [3],
    },
    {
        "chapterCode": "C12-CH03-MATRICES",
        "chapterNumber": 3,
        "title": "Matrices",
        "pages": [4, 5, 6, 7, 8],
    },
    {
        "chapterCode": "C12-CH04-DETERMINANTS",
        "chapterNumber": 4,
        "title": "Determinants",
        "pages": [8, 9, 10, 11],
    },
    {
        "chapterCode": "C12-CH05-CONTINUITY-DIFF",
        "chapterNumber": 5,
        "title": "Continuity and Differentiability",
        "pages": [12, 13, 14],
    },
    {
        "chapterCode": "C12-CH06-APP-DERIVATIVES",
        "chapterNumber": 6,
        "title": "Application of Derivatives",
        "pages": [14, 15, 16, 17, 18],
    },
    {
        "chapterCode": "C12-CH07-INTEGRALS",
        "chapterNumber": 7,
        "title": "Integrals",
        "pages": [19, 20, 21],
    },
    {
        "chapterCode": "C12-CH08-APP-INTEGRALS",
        "chapterNumber": 8,
        "title": "Application of Integrals",
        "pages": [22],
    },
    {
        "chapterCode": "C12-CH09-DIFF-EQ",
        "chapterNumber": 9,
        "title": "Differential Equations",
        "pages": [23, 24, 25],
    },
    {
        "chapterCode": "C12-CH10-VECTORS",
        "chapterNumber": 10,
        "title": "Vector Algebra",
        "pages": [25, 26, 27],
    },
    {
        "chapterCode": "C12-CH11-3D-GEOM",
        "chapterNumber": 11,
        "title": "Three Dimensional Geometry",
        "pages": [28, 29],
    },
    {
        "chapterCode": "C12-CH12-LP",
        "chapterNumber": 12,
        "title": "Linear Programming",
        "pages": [29, 30],
    },
    {
        "chapterCode": "C12-CH13-PROBABILITY-III",
        "chapterNumber": 13,
        "title": "Probability",
        "pages": [30, 31, 32],
    },
]
PAGE_OWNERS: dict[int, list[int]] = {}
for segment_index, segment in enumerate(NOTES_SEGMENTS):
    for page_number in segment["pages"]:
        PAGE_OWNERS.setdefault(page_number, []).append(segment_index)

# Question-bank chapter PDFs present at repo root.
CHAPTER_PDF_SOURCES = [
    ("C12-CH02-INV-TRIG", 2, "Inverse Trigonometric Functions", "InverseTrignometry.pdf"),
    ("C12-CH03-MATRICES", 3, "Matrices", "Matrices.pdf"),
    ("C12-CH04-DETERMINANTS", 4, "Determinants", "Determinants.pdf"),
    ("C12-CH05-CONTINUITY-DIFF", 5, "Continuity and Differentiability", "ContinuityAndDifferentiability.pdf"),
    ("C12-CH06-APP-DERIVATIVES", 6, "Application of Derivatives", "ApplicationOfDerivatives.pdf"),
    ("C12-CH07-INTEGRALS", 7, "Integrals", "Integral.pdf"),
    ("C12-CH08-APP-INTEGRALS", 8, "Application of Integrals", "ApplicationOfIntegral.pdf"),
    ("C12-CH09-DIFF-EQ", 9, "Differential Equations", "DifferentialEquation.pdf"),
    ("C12-CH10-VECTORS", 10, "Vector Algebra", "Vectors.pdf"),
    ("C12-CH13-PROBABILITY-III", 13, "Probability", "Probability.pdf"),
]

NOTES_ONLY_PROBLEM_CHAPTERS = {
    "C12-CH01-RELATIONS-FUNCTIONS-II",
    "C12-CH11-3D-GEOM",
    "C12-CH12-LP",
}

QUESTION_MARKERS = [
    "MULTIPLE CHOICE QUESTIONS",
    "QUESTIONS WITH SOLUTIONS",
    "QUESTIONS AND SOLUTIONS",
    "CHAPTER TEST",
    "ASSERTION AND REASON TYPE QUESTIONS",
    "VERY SHORT ANSWER TYPE QUESTIONS",
    "SHORT ANSWER TYPE-I QUESTIONS",
    "SHORT ANSWER TYPE-1 QUESTIONS",
    "SHORT ANSWER TYPE-II QUESTIONS",
    "SHORT ANSWER TYPE-ll QUESTIONS",
    "LONG ANSWER TYPE QUESTIONS",
    "SATQ",
]
QUESTION_MARKER_RE = re.compile("|".join(re.escape(m) for m in QUESTION_MARKERS), re.IGNORECASE)

SECTION_DIFFICULTY_RULES = [
    (re.compile(r"multiple choice|objective type|assertion and reason", re.IGNORECASE), 2, "mcq"),
    (re.compile(r"very short answer", re.IGNORECASE), 2, "very_short"),
    (re.compile(r"short answer", re.IGNORECASE), 3, "short_answer"),
    (re.compile(r"case study", re.IGNORECASE), 4, "case_study"),
    (re.compile(r"long answer", re.IGNORECASE), 4, "long_answer"),
]
QUESTION_START_RE = re.compile(
    r"^\s*(?:Q\s*\.?\s*(?:No\.?\s*)?)?(\d{1,2})(?:\s*[\).:\-]|\s{1,3})(.+)?$",
    re.IGNORECASE,
)


@dataclass
class ChapterProblem:
    problemKey: str
    ncertClass: str
    chapterNumber: int
    chapterTitleHint: str
    qIndex: int
    text: str
    sourceRef: str
    difficultyLevel: int
    sourceFamily: str = "OCR"


def ensure_tesseract_ready() -> None:
    trained = TESSDATA_DIR / "eng.traineddata"
    if not trained.exists():
        raise FileNotFoundError(
            f"Missing OCR language file: {trained}. Download eng.traineddata into tools/tessdata first."
        )
    pytesseract.pytesseract.tesseract_cmd = "tesseract"


def render_page_image(doc: fitz.Document, page_index: int, zoom: float) -> Image.Image:
    pix = doc[page_index].get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
    return Image.frombytes("RGB", [pix.width, pix.height], pix.samples)


def ocr_page(doc: fitz.Document, page_index: int, zoom: float = 1.8) -> str:
    img = render_page_image(doc, page_index, zoom)
    return pytesseract.image_to_string(img, lang="eng", config="--psm 6")


def clean_page_text(text: str) -> str:
    lines: list[str] = []
    for raw in text.replace("\r", "\n").splitlines():
        line = raw.strip()
        if not line:
            lines.append("")
            continue
        line = line.replace("|", "I")
        line = line.replace("¢", "e")
        line = line.replace("‘", "'").replace("’", "'")
        line = re.sub(r"\s+", " ", line)
        # Drop obvious viewer/search overlay artefacts on the first note page.
        if re.search(r"find.?in document|scrisp|^\[scrisp\]", line, re.IGNORECASE):
            continue
        lines.append(line)
    return "\n".join(lines).strip()


def strip_to_chapter_start(text: str) -> str:
    m = re.search(r"CHAPTER\s*[:\-]", text, re.IGNORECASE)
    if m:
        return text[m.start():].strip()
    return text.strip()


def truncate_at_next_chapter(text: str) -> str:
    matches = list(re.finditer(r"CHAPTER\s*[:\-]", text, re.IGNORECASE))
    if len(matches) >= 2:
        return text[: matches[1].start()].strip()
    if len(matches) == 1 and matches[0].start() > 80:
        return text[: matches[0].start()].strip()
    return text.strip()


def title_pattern(title: str) -> str:
    return r"\s+".join(re.escape(token) for token in title.split())


def locate_shared_page_start(text: str, chapter_title: str) -> int | None:
    patterns = [
        rf"CHAPTER\s*[:\-]?\s*{title_pattern(chapter_title)}",
        r"CHAPTER\s*[:\-]",
        r"SYLLABUS\s*:",
        r"Definitions?\s+and\s+Formulae\s*:",
        r"Definations?\s+and\s+Formulae\s*:",
    ]
    for pattern in patterns:
        match = re.search(pattern, text, re.IGNORECASE)
        if match:
            return match.start()
    return None


def locate_shared_page_end(text: str, next_title: str) -> int | None:
    patterns = [
        rf"CHAPTER\s*[:\-]?\s*{title_pattern(next_title)}",
        r"CHAPTER\s*[:\-]",
        r"SYLLABUS\s*:",
    ]
    for pattern in patterns:
        match = re.search(pattern, text, re.IGNORECASE)
        if match and match.start() > 0:
            return match.start()
    return None


def slice_note_page_text(text: str, segment_index: int, page_number: int, chapter_title: str) -> str:
    owners = PAGE_OWNERS.get(page_number, [])
    if not owners:
        return text.strip()

    prior = [owner for owner in owners if owner < segment_index]
    if prior:
        start = locate_shared_page_start(text, chapter_title)
        if start is not None:
            text = text[start:]

    later = [owner for owner in owners if owner > segment_index]
    if later:
        next_segment = NOTES_SEGMENTS[min(later)]
        end = locate_shared_page_end(text, next_segment["title"])
        if end is not None:
            text = text[:end]

    return text.strip()


def split_content_and_questions(text: str) -> tuple[str, str]:
    marker = QUESTION_MARKER_RE.search(text)
    if not marker:
        return text.strip(), ""
    return text[: marker.start()].strip(), text[marker.start() :].strip()


def collapse_text(text: str) -> str:
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def normalise_problem_text(text: str) -> str:
    text = text.replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{2,}", "\n", text)
    text = re.sub(r"\s+\n", "\n", text)
    text = re.sub(r"\n\s+", "\n", text)
    return text.strip(" .\n\t")


def section_difficulty(line: str, current_level: int, current_tag: str) -> tuple[int, str]:
    for pattern, level, tag in SECTION_DIFFICULTY_RULES:
        if pattern.search(line):
            return level, tag
    return current_level, current_tag


def parse_question_blocks(
    text: str,
    chapter_code: str,
    chapter_number: int,
    chapter_title: str,
    source_ref: str,
) -> list[ChapterProblem]:
    problems: list[ChapterProblem] = []
    current_level = 3
    current_tag = "mixed"
    current_q: dict | None = None
    seen_keys: set[str] = set()
    running_index = 0

    def flush() -> None:
        nonlocal current_q, running_index
        if not current_q:
            return
        body = normalise_problem_text("\n".join(current_q["lines"]))
        if len(body) < 18:
            current_q = None
            return
        key_base = re.sub(r"[^A-Z0-9]+", "-", f"{chapter_code}-{current_q['tag']}-Q{current_q['num']:02d}").strip("-")
        body_key = re.sub(r"\W+", "", body.lower())[:200]
        dedupe_key = f"{key_base}:{body_key}"
        if dedupe_key in seen_keys:
            current_q = None
            return
        seen_keys.add(dedupe_key)
        running_index += 1
        problems.append(
            ChapterProblem(
                problemKey=f"OCR-{key_base}",
                ncertClass="CLASS_12",
                chapterNumber=chapter_number,
                chapterTitleHint=chapter_title,
                qIndex=running_index,
                text=body,
                sourceRef=source_ref,
                difficultyLevel=current_q["level"],
            )
        )
        current_q = None

    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        current_level, current_tag = section_difficulty(line, current_level, current_tag)
        q_match = QUESTION_START_RE.match(line)
        if q_match:
            number = int(q_match.group(1))
            starter = (q_match.group(2) or "").strip()
            # Filter obvious false-positives like isolated page numbers.
            if starter or current_q is not None or number <= 40:
                flush()
                current_q = {
                    "num": number,
                    "lines": [starter] if starter else [],
                    "level": current_level,
                    "tag": current_tag,
                }
                continue
        if current_q:
            current_q["lines"].append(line)

    flush()
    return problems


def chunk_note_text(text: str) -> str:
    lines = [line.strip() for line in text.splitlines()]
    lines = [line for line in lines if line]
    body = "\n".join(lines)
    body = re.sub(r"\n{3,}", "\n\n", body)
    return body.strip()


def clean_note_content(content: str) -> str:
    content = re.sub(r"^CHAPTER\s*[:\-]\s*[^\n]+", "", content, flags=re.IGNORECASE).strip()
    content = re.sub(
        r"^SYLLABUS\s*:\s*.*?(?:Def[a-z0-9\s]{0,24}Formulae|Definition:)",
        "",
        content,
        flags=re.IGNORECASE | re.DOTALL,
    ).strip()
    content = re.sub(
        r"^(?:Definitions?\s+and\s+Formulae|Definations?\s+and\s+Formulae|Definition:)\s*:?",
        "",
        content,
        flags=re.IGNORECASE,
    ).strip()
    formula_heading = re.search(r"Def[a-z0-9\s]{0,24}Formulae\s*:", content, re.IGNORECASE)
    if formula_heading and 0 < formula_heading.start() < 200:
        content = content[formula_heading.end() :].strip()
    content = re.sub(r"^\d+\s*$", "", content, flags=re.MULTILINE).strip()
    content = re.sub(r"^[\s:;.,>\-]+", "", content).strip()
    return content


def load_mmd_fallback_problems() -> list[ChapterProblem]:
    if not MMD_GRADE12_PROBLEMS_PATH.exists():
        return []

    chapter_by_number = {segment["chapterNumber"]: segment for segment in NOTES_SEGMENTS}
    parsed = json.loads(MMD_GRADE12_PROBLEMS_PATH.read_text(encoding="utf-8"))
    items = parsed.get("problems", [])
    fallback_numbers = {
        chapter_by_number_by_code["chapterNumber"]
        for chapter_by_number_by_code in NOTES_SEGMENTS
        if chapter_by_number_by_code["chapterCode"] in NOTES_ONLY_PROBLEM_CHAPTERS
    }

    problems: list[ChapterProblem] = []
    for item in items:
        chapter_number = int(item.get("chapterNumber") or 0)
        if chapter_number not in fallback_numbers:
            continue
        chapter = chapter_by_number.get(chapter_number)
        if not chapter:
            continue
        text = normalise_problem_text(item.get("text", ""))
        if len(text) < 18:
            continue
        problems.append(
            ChapterProblem(
                problemKey=item.get("problemKey") or f"NCERT-C12-CH{chapter_number:02d}-Q{item.get('qIndex') or 0}",
                ncertClass="CLASS_12",
                chapterNumber=chapter_number,
                chapterTitleHint=chapter["title"],
                qIndex=int(item.get("qIndex") or 0),
                text=text,
                sourceRef=f"{MMD_GRADE12_PROBLEMS_PATH.name}:{item.get('problemKey') or item.get('qIndex') or '?'}",
                difficultyLevel=int(item.get("difficultyLevel") or 3),
                sourceFamily="MMD_FALLBACK",
            )
        )
    return problems


def extract_notes_pdf() -> tuple[dict[str, dict], list[ChapterProblem]]:
    doc = fitz.open(str(NOTES_PDF))
    try:
        page_cache: dict[int, str] = {}
        if NOTES_PAGE_CACHE_PATH.exists():
            cached = json.loads(NOTES_PAGE_CACHE_PATH.read_text(encoding="utf-8"))
            page_cache = {int(key): value for key, value in cached.items()}
        for seg in NOTES_SEGMENTS:
            for page_no in seg["pages"]:
                if page_no in page_cache:
                    continue
                raw = ocr_page(doc, page_no - 1, zoom=1.8)
                page_cache[page_no] = clean_page_text(raw)

        OCR_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
        NOTES_PAGE_CACHE_PATH.write_text(
            json.dumps({str(k): v for k, v in page_cache.items()}, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )

        note_entries: dict[str, dict] = {}
        note_problems: list[ChapterProblem] = []
        for segment_index, seg in enumerate(NOTES_SEGMENTS):
            chapter_code = seg["chapterCode"]
            chapter_number = seg["chapterNumber"]
            chapter_title = seg["title"]
            content_parts: list[str] = []
            question_parts: list[str] = []
            syllabus = ""
            syllabus_block = ""

            for idx, page_no in enumerate(seg["pages"]):
                page_text = page_cache[page_no]
                if idx == 0:
                    page_text = strip_to_chapter_start(page_text)
                page_text = slice_note_page_text(page_text, segment_index, page_no, chapter_title)
                page_text = truncate_at_next_chapter(page_text)

                content, questions = split_content_and_questions(page_text)

                if not syllabus:
                    m = re.search(
                        r"SYLLABUS\s*:\s*(.*?)(?:Def[a-z0-9\s]{0,24}Formulae|Definition:|MULTIPLE CHOICE QUESTIONS|QUESTIONS AND SOLUTIONS|$)",
                        content,
                        re.IGNORECASE | re.DOTALL,
                    )
                    if m:
                        syllabus = collapse_text(m.group(1))
                        syllabus_block = m.group(0)

                if syllabus_block and syllabus_block in content:
                    content = content.replace(syllabus_block, "", 1).strip()

                content = clean_note_content(content)

                if content:
                    content_parts.append(content)
                if questions:
                    question_parts.append(questions)

            note_text = chunk_note_text("\n\n".join(content_parts))
            note_entries[chapter_code] = {
                "chapterCode": chapter_code,
                "chapterNumber": chapter_number,
                "chapterTitle": chapter_title,
                "sourcePdf": NOTES_PDF.name,
                "sourcePages": seg["pages"],
                "syllabus": syllabus or chapter_title,
                "notes": note_text,
            }

            if question_parts:
                combined_questions = "\n\n".join(question_parts)
                note_problems.extend(
                    parse_question_blocks(
                        combined_questions,
                        chapter_code,
                        chapter_number,
                        chapter_title,
                        source_ref=f"{NOTES_PDF.name}:pages={seg['pages'][0]}-{seg['pages'][-1]}",
                    )
                )

        return note_entries, note_problems
    finally:
        doc.close()


def extract_problem_pdfs() -> list[ChapterProblem]:
    OCR_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    page_dump: dict[str, dict[str, str]] = {}
    if CHAPTER_PAGE_CACHE_PATH.exists():
        page_dump = json.loads(CHAPTER_PAGE_CACHE_PATH.read_text(encoding="utf-8"))
    problems: list[ChapterProblem] = []

    for chapter_code, chapter_number, chapter_title, filename in CHAPTER_PDF_SOURCES:
        pdf_path = REPO_ROOT / filename
        doc = fitz.open(str(pdf_path))
        try:
            page_texts: list[str] = []
            page_dump.setdefault(filename, {})
            for page_idx in range(len(doc)):
                cached = page_dump[filename].get(str(page_idx + 1))
                if cached:
                    page_texts.append(cached)
                    continue
                raw = ocr_page(doc, page_idx, zoom=2.2)
                cleaned = clean_page_text(raw)
                page_texts.append(cleaned)
                page_dump[filename][str(page_idx + 1)] = cleaned
            combined = "\n\n".join(page_texts)
            problems.extend(
                parse_question_blocks(
                    combined,
                    chapter_code,
                    chapter_number,
                    chapter_title,
                    source_ref=f"{filename}:pages=1-{len(doc)}",
                )
            )
        finally:
            doc.close()

    CHAPTER_PAGE_CACHE_PATH.write_text(
        json.dumps(page_dump, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )
    return problems


def dedupe_problems(items: Iterable[ChapterProblem]) -> list[ChapterProblem]:
    deduped: list[ChapterProblem] = []
    seen: set[str] = set()
    for item in items:
        body_key = re.sub(r"\W+", "", item.text.lower())[:220]
        key = f"{item.chapterNumber}:{body_key}"
        if key in seen:
            continue
        seen.add(key)
        deduped.append(item)
    for index, item in enumerate(deduped, start=1):
        item.qIndex = index
    return deduped


def write_outputs(notes_map: dict[str, dict], problems: list[ChapterProblem]) -> None:
    NOTES_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    PROBLEMS_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)

    NOTES_JSON_PATH.write_text(
        json.dumps(notes_map, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )

    problems_payload = {
        "version": f"class12-ocr-problems@{datetime.now(timezone.utc).strftime('%Y-%m-%d')}",
        "ncertClass": "CLASS_12",
        "problems": [problem.__dict__ for problem in problems],
    }
    PROBLEMS_JSON_PATH.write_text(
        json.dumps(problems_payload, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )

    report = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "notesPdf": NOTES_PDF.name,
        "noteChapters": len(notes_map),
        "problemCount": len(problems),
        "problemSourcePdfs": [row[3] for row in CHAPTER_PDF_SOURCES],
        "notesOnlyProblemChapters": sorted(NOTES_ONLY_PROBLEM_CHAPTERS),
    }
    REPORT_JSON_PATH.write_text(
        json.dumps(report, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )


def main() -> int:
    ensure_tesseract_ready()
    notes_map, note_problems = extract_notes_pdf()
    chapter_problems = extract_problem_pdfs()
    mmd_fallback_problems = load_mmd_fallback_problems()

    # Keep note-PDF problems only for chapters without dedicated chapter-PDF question banks.
    combined = list(chapter_problems) + [
        p for p in note_problems if any(code in p.problemKey for code in NOTES_ONLY_PROBLEM_CHAPTERS)
    ] + mmd_fallback_problems
    final_problems = dedupe_problems(combined)
    write_outputs(notes_map, final_problems)

    print(
        json.dumps(
            {
                "notesChapters": len(notes_map),
                "noteProblems": len(note_problems),
                "chapterPdfProblems": len(chapter_problems),
                "mmdFallbackProblems": len(mmd_fallback_problems),
                "finalProblems": len(final_problems),
                "notesJson": str(NOTES_JSON_PATH),
                "problemsJson": str(PROBLEMS_JSON_PATH),
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
