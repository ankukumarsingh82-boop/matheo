from __future__ import annotations

import re

from app.schemas import ExtractedQuestion
from app.utils import (
    gradable_questions,
    normalize_question_number,
    parent_question_number,
    should_remap_answer_slices,
)

# Sub-part headers: "3(i)", "3 [b]", "3 a." — an unbracketed letter must be
# followed by closing punctuation, otherwise "5. x = a cos t" reads as "5x"
# and "3. Volume" as "3v", stealing the real question's slice.
# Optional leading "\[" / "\(" covers OCR that wraps each answer header in a
# display/inline math fence (e.g. "\[7.\; r=1\text{ cm}\]").
_SUBPART_HEADER_RE = re.compile(
    r"(?:^|\n)\s*(?:\\[\[\(])?\s*(?:Q(?:uestion)?\s*)?"
    r"(?<!\d)(?P<parent>\d+)"
    r"(?:\s*[\.\):]|\s*)?"
    r"(?:\(\s*(?P<paren>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*\)"
    r"|\[\s*(?P<bracket>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*\]"
    r"|(?P<bare>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*[\.\):](?!\d))",
    re.IGNORECASE,
)

# Line-start "3." / "Q4)" style headers. The trailing (?!\d) rejects decimals
# such as "3.14" being read as a header for question 3.
_SIMPLE_HEADER_RE = re.compile(
    r"(?:^|\n)\s*(?:\\[\[\(])?\s*(?:Q(?:uestion)?\s*)?(?<!\d)(\d+)(?!\d)\s*[\.\):](?!\d)",
    re.IGNORECASE,
)


def _canonical_subpart_key(parent: str, subpart: str) -> str:
    label = subpart.lower().strip("()[] ")
    return normalize_question_number(f"{parent}{label}")


def _max_parent_number(questions: list[ExtractedQuestion]) -> int | None:
    parents: list[int] = []
    for question in questions:
        raw = (question.questionNumber or "").strip()
        # Skip non-numeric labels (e.g. "7-VI") — only pure leading digit parents.
        match = re.match(r"^(\d+)$", raw) or re.match(r"^(\d+)(?=\D)", raw)
        if not match:
            continue
        try:
            parents.append(int(match.group(1)))
        except ValueError:
            continue
    return max(parents) if parents else None


def _find_question_headers(
    ocr_text: str,
    max_parent: int | None = None,
) -> list[tuple[int, int, str]]:
    """Return (start, content_start, key) for each header occurrence, in reading order.

    Unlike earlier versions, duplicate keys are kept: a re-attempt of a question
    later in the sheet is a real boundary whose chunk must be preserved.
    Headers whose parent number exceeds the largest published question number are
    ignored (numbered solution steps, page numbers, stray dates).
    """

    def _accept(parent: str) -> bool:
        if max_parent is None:
            return True
        try:
            return int(parent) <= max_parent
        except ValueError:
            return True

    headers: list[tuple[int, int, str]] = []
    subpart_spans: list[tuple[int, int]] = []
    for match in _SUBPART_HEADER_RE.finditer(ocr_text):
        parent = match.group("parent")
        if not _accept(parent):
            continue
        subpart = match.group("paren") or match.group("bracket") or match.group("bare") or ""
        key = (
            _canonical_subpart_key(parent, subpart)
            if subpart
            else normalize_question_number(parent)
        )
        headers.append((match.start(), match.end(), key))
        subpart_spans.append((match.start(), match.end()))

    for match in _SIMPLE_HEADER_RE.finditer(ocr_text):
        parent = match.group(1)
        if not _accept(parent):
            continue
        if any(start <= match.start() < end for start, end in subpart_spans):
            continue
        headers.append((match.start(), match.end(), normalize_question_number(parent)))

    headers.sort(key=lambda item: item[0])
    return headers


def _credit_key_for_slice(key: str, question_keys: set[str]) -> tuple[str, str] | None:
    """Return (credit_key, optional_prefix) for a header key, or None to drop.

    OR-style student headers like ``34.(B)`` produce key ``34b``. When the
    setup only publishes parent ``34``, fold the chunk onto the parent and
    prefix the branch label so marking can still see which choice was taken.
    """
    if not question_keys or key in question_keys:
        return key, ""
    parent = parent_question_number(key)
    if parent == key or parent not in question_keys:
        return None
    suffix = key[len(parent) :]
    if not suffix:
        return None
    return parent, f"({suffix.upper()}) "


def slice_answer_sheet(
    ocr_text: str,
    questions: list[ExtractedQuestion],
) -> dict[str, str]:
    """Cut OCR text into per-question chunks anchored on written question headers.

    - The header token itself is stripped so chunks contain work only.
    - Repeated headers for the same question (re-attempts) are concatenated in
      reading order rather than dropped.
    - Headers numbered beyond the published question range are ignored so
      decimals / numbered steps cannot steal text from the real question.
    - OR-branch headers (``34.(B)`` → ``34b``) fold onto the published parent
      when the setup only has the parent number.
    """
    if not ocr_text or not ocr_text.strip():
        return {}
    question_keys = {normalize_question_number(q.questionNumber) for q in questions}
    headers = _find_question_headers(ocr_text, max_parent=_max_parent_number(questions))
    if not headers:
        return {}
    slices: dict[str, str] = {}
    for index, (_start, content_start, key) in enumerate(headers):
        end = headers[index + 1][0] if index + 1 < len(headers) else len(ocr_text)
        chunk = ocr_text[content_start:end].strip()
        if not chunk:
            continue
        credited = _credit_key_for_slice(key, question_keys)
        if credited is None:
            continue
        credit_key, prefix = credited
        chunk = f"{prefix}{chunk}" if prefix else chunk
        if credit_key in slices:
            slices[credit_key] = f"{slices[credit_key]}\n{chunk}"
        else:
            slices[credit_key] = chunk
    return slices


def remap_slices_to_gradable_questions(
    slices: dict[str, str],
    questions: list[ExtractedQuestion],
) -> dict[str, str]:
    """Shift student-written numbering onto gradable questions.

    When the setup still contains non-gradable title/header rows, students
    number their answers 1..n against the real questions only; map those keys
    onto the gradable questions in order.
    """
    if not slices or not should_remap_answer_slices(questions):
        return slices
    gradable = gradable_questions(questions)
    mapping = {
        str(index): normalize_question_number(question.questionNumber)
        for index, question in enumerate(gradable, start=1)
    }
    return {mapping.get(key, key): text for key, text in slices.items()}


def _hint_sort_key(key: str) -> tuple[int, str]:
    match = re.match(r"^(\d+)", key)
    return (int(match.group(1)) if match else 10**6, key)


def build_slice_hints(slices: dict[str, str], max_chars: int = 80) -> str:
    """Render slicer output as anchor hints for the LLM extract prompt."""
    if not slices:
        return "(none)"
    lines: list[str] = []
    for key in sorted(slices, key=_hint_sort_key):
        text = slices[key].strip()
        first_line = text.splitlines()[0][:max_chars] if text else ""
        lines.append(f"- Q{key}: {first_line}")
    return "\n".join(lines)
