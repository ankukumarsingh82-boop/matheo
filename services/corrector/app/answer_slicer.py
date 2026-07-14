from __future__ import annotations

import re

from app.schemas import ExtractedQuestion, ExtractedStudentAnswer
from app.utils import normalize_question_number

_SUBPART_HEADER_RE = re.compile(
    r"(?:^|\n)\s*(?:Q(?:uestion)?\s*)?"
    r"(?<!\d)(\d+)"
    r"(?:\s*[\.\):]|\s*)?"
    r"(\(?\s*(i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*\)?|\[\s*(i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*\])",
    re.IGNORECASE,
)


def _canonical_subpart_key(parent: str, subpart: str) -> str:
    label = subpart.lower().strip("()[] ")
    return normalize_question_number(f"{parent}{label}")


def _find_question_headers(ocr_text: str) -> list[tuple[int, str, str]]:
    headers: list[tuple[int, str, str]] = []
    seen: set[str] = set()
    for match in _SUBPART_HEADER_RE.finditer(ocr_text):
        parent = match.group(1)
        subpart = match.group(2) or match.group(3) or ""
        key = _canonical_subpart_key(parent, subpart) if subpart else normalize_question_number(parent)
        if key in seen:
            continue
        seen.add(key)
        headers.append((match.start(), parent, key))
    simple_re = re.compile(
        r"(?:^|\n)\s*(?:Q(?:uestion)?\s*)?(?<!\d)(\d+)(?!\d)\s*[\.\):]",
        re.IGNORECASE,
    )
    for match in simple_re.finditer(ocr_text):
        parent = match.group(1)
        key = normalize_question_number(parent)
        if key in seen:
            continue
        seen.add(key)
        headers.append((match.start(), parent, key))
    headers.sort(key=lambda item: item[0])
    return headers


def slice_answer_sheet(
    ocr_text: str,
    questions: list[ExtractedQuestion],
) -> dict[str, str]:
    if not ocr_text or not ocr_text.strip():
        return {}
    headers = _find_question_headers(ocr_text)
    if not headers:
        return {}
    slices: dict[str, str] = {}
    for index, (start, _parent, key) in enumerate(headers):
        end = headers[index + 1][0] if index + 1 < len(headers) else len(ocr_text)
        chunk = ocr_text[start:end].strip()
        if chunk:
            existing = slices.get(key, "")
            if len(chunk) > len(existing):
                slices[key] = chunk
    question_keys = {normalize_question_number(q.questionNumber) for q in questions}
    return {key: text for key, text in slices.items() if key in question_keys or not question_keys}


def _pick_work_source(llm_work: str, slice_work: str) -> str:
    if not slice_work:
        return llm_work
    if not llm_work:
        return slice_work
    return slice_work if len(slice_work) >= len(llm_work) else llm_work


def answers_from_slices_when_ready(
    slices: dict[str, str],
    questions: list[ExtractedQuestion],
) -> list[ExtractedStudentAnswer] | None:
    """Build per-question answers from OCR slices only when every question is covered.

    Partial coverage used to skip the LLM splitter and mark missing questions as
    "no attempt" with 0% confidence (e.g. Q4/Q5 blank while Q1–Q3/Q6 sliced).
    Require full coverage before taking this fast path; otherwise fall through to
    LLM extraction and merge with whatever slices we have.
    """
    if not questions:
        return None
    keys = [normalize_question_number(q.questionNumber) for q in questions]
    covered = sum(1 for key in keys if slices.get(key, "").strip())
    # Only skip LLM when every known question has a non-empty OCR header slice.
    if covered < len(keys):
        return None

    items: list[ExtractedStudentAnswer] = []
    for question in questions:
        key = normalize_question_number(question.questionNumber)
        slice_text = slices.get(key, "").strip()
        items.append(
            ExtractedStudentAnswer(
                questionNumber=question.questionNumber,
                questionLabel=question.questionLabel,
                question=question.question,
                studentWork=slice_text or None,
                studentAnswer=None,
                hasStudentWork=bool(slice_text),
                confidence=0.78 if slice_text else 0.0,
                llmStudentWork=None,
            )
        )
    return items


def merge_sliced_answers(
    llm_items: list[ExtractedStudentAnswer],
    slices: dict[str, str],
) -> list[ExtractedStudentAnswer]:
    if not slices:
        for item in llm_items:
            if item.studentWork and not item.llmStudentWork:
                item.llmStudentWork = item.studentWork
        return llm_items

    by_key: dict[str, ExtractedStudentAnswer] = {}
    for item in llm_items:
        key = normalize_question_number(item.questionNumber)
        if item.studentWork and not item.llmStudentWork:
            item = item.model_copy(update={"llmStudentWork": item.studentWork})
        by_key[key] = item

    for key, slice_text in slices.items():
        existing = by_key.get(key)
        slice_work = slice_text.strip()
        if not slice_work:
            continue
        if existing is None:
            by_key[key] = ExtractedStudentAnswer(
                questionNumber=key,
                questionLabel=key,
                studentWork=slice_work,
                llmStudentWork=None,
                studentAnswer=None,
                hasStudentWork=True,
                confidence=0.7,
            )
            continue
        llm_work = (existing.llmStudentWork or existing.studentWork or "").strip()
        chosen = _pick_work_source(llm_work, slice_work)
        updates: dict = {
            "llmStudentWork": llm_work or existing.llmStudentWork,
            "studentWork": chosen,
            "hasStudentWork": bool(chosen),
        }
        if chosen == slice_work and existing.confidence < 0.75:
            updates["confidence"] = 0.75
        by_key[key] = existing.model_copy(update=updates)

    return list(by_key.values())
