from __future__ import annotations

import re

from app.schemas import ExtractedQuestion, ExtractedStudentAnswer, QuestionMarks, QuestionOnlySetup

_PARENT_NUMBER_RE = re.compile(r"^(\d+)")
_SUBPART_RE = re.compile(
    r"[\(\[](i{1,3}|iv|v|vi{0,3}|ix|x{1,3}|[a-e])[\)\]]",
    re.IGNORECASE,
)
_QUESTION_VERB_RE = re.compile(
    r"\b(find|prove|show|calculate|evaluate|determine|solve|differentiate|integrate|simplify|verify|establish|derive|state|define|distinguish|justify)\b",
    re.IGNORECASE,
)
_IF_THEN_RE = re.compile(r"\bif\b.+\bthen\b", re.IGNORECASE | re.DOTALL)
_MCQ_OPTIONS_RE = re.compile(r"\(\s*[a-e]\s*\)", re.IGNORECASE)
_MCQ_OPTION_RE = re.compile(
    r"^(?:\(?)?(?:option\s*)?([a-e1-4])(?:\)?)?\.?\s*$",
    re.IGNORECASE,
)
_MCQ_ANSWER_LINE_RE = re.compile(
    r"^(?:answer|ans)\s*[:.]?\s*(?:\(?)?(?:option\s*)?([a-e1-4])(?:\)?)?\.?\s*$",
    re.IGNORECASE,
)
_MCQ_SELECTED_RE = re.compile(
    r"(?:selected|chosen|circled)\s+(?:option\s*)?([a-e1-4])\b",
    re.IGNORECASE,
)
_OCR_SELECTED_LINE_RE = re.compile(
    r"(?:SELECTED|CIRCLED)\s*:\s*(?:\(?)?([A-Ea-e1-4])(?:\)?)?",
    re.IGNORECASE,
)
# Trailing context after an MCQ letter that marks the selection as rejected.
_MCQ_REJECTED_CONTEXT_RE = re.compile(
    r"(?:crossed\s*out|cancelled|canceled|struck|strike|rejected)",
    re.IGNORECASE,
)
_MCQ_REJECTED_LOOKAHEAD_CHARS = 40
_CIRCLED_OPTION_MAP = {"①": "1", "②": "2", "③": "3", "④": "4"}
FILE_WRAPPER_RE = re.compile(r"^File\s+\d+:\s*[^\n]*\n?", re.MULTILINE)
_TRIG_N_RE = re.compile(
    r"\b(sin|cos|tan|cot|sec|cosec|csc)\s+n\b",
    re.IGNORECASE,
)
_TRIG_PI_WORD_RE = re.compile(
    r"\b(sin|cos|tan|cot|sec|cosec|csc)\s+pi\b",
    re.IGNORECASE,
)
_LOG_MISREAD_RE = re.compile(r"\b(?:1og|10g|l0g)\b", re.IGNORECASE)
_NESTED_EXP_RE = re.compile(r"([a-zA-Z0-9]+)\^\(([^)]+)\)", re.IGNORECASE)
_SQRT_PAREN_RE = re.compile(r"sqrt\s*\(\s*([^)]+)\s*\)", re.IGNORECASE)
_SQRT_UNICODE_RE = re.compile(r"√\s*\(?\s*([^)\s;,]+)\s*\)?")
_BARE_FRAC_RE = re.compile(
    r"([^\s/]+(?:\+[^\s/]+)*)\s*/\s*([^\s/]+(?:\+[^\s/]+)*)",
)
_STRAY_TEXT_BRACE_RE = re.compile(r"\\text\{([^{}]*)\}\s*\}")
# Same OCR artefact, but the label span closes before the stray brace:
# `\(\text{a}\) } -x \le -7`.
_STRAY_BRACE_AFTER_CLOSE_RE = re.compile(r"(\\text\{[^{}]*\}\s*\\\))\s*\}")
_MCQ_TEXT_LABEL_RE = re.compile(r"\\text\{[a-dA-D]\}")
_MCQ_PAREN_LABEL_RE = re.compile(r"\([a-dA-D]\)")
_LEADING_STRAY_BRACE_RE = re.compile(r"^\s*\\?\}\s*")
_TRAILING_OPEN_TEXT_RE = re.compile(r"\s*\\text\{[^{}]*$")
_TRAILING_OPEN_MATH_RE = re.compile(r"\s*\\\($")
# The variable letter must not start a longer word, otherwise prose such as
# "second attempt" is mangled into "\sec ond attempt".
_BARE_TRIG_RE = re.compile(
    r"\b(sin|cos|tan|cot|sec|cosec|csc)\s*(\(|([a-zA-Z])(?![a-zA-Z]))", re.IGNORECASE
)
_LOG_X_RE = re.compile(r"\\log\s*\\x\b", re.IGNORECASE)
_LN_X_RE = re.compile(r"\\ln\s*\\x\b", re.IGNORECASE)
_TRAILING_BEFORE_CLOSE_RE = re.compile(r"\\+\)")
_TRAILING_BEFORE_BRACKET_CLOSE_RE = re.compile(r"\\+\]")
_DOLLAR_INLINE_RE = re.compile(r"(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)")

# Keep repair order aligned with corrector-ui/src/utils/mathText.ts
REPAIR_CHAIN = (
    "_repair_dollar_delimiters",
    "_repair_stray_text_braces",
    "_repair_mcq_options_line",
    "_repair_nested_exponents",
    "_repair_sqrt_notation",
    "_repair_math_symbols",
    "_repair_bare_fractions",
    "_repair_bare_trig",
    "_remove_extra_closing_braces",
)


def normalize_question_number(value: str) -> str:
    if not value:
        return ""
    text = value.strip().lower()
    text = re.sub(r"^question\s+", "", text)
    text = re.sub(r"^q", "", text)
    text = text.replace("(", "").replace(")", "")
    text = text.replace("[", "").replace("]", "")
    text = text.replace(" ", "")
    return text.rstrip(".")


def question_number_header_pattern(question_number: str) -> re.Pattern[str]:
    parent = re.match(r"^(\d+)", question_number.strip())
    number = parent.group(1) if parent else question_number.strip()
    return re.compile(
        rf"(?:^|\n)\s*(?:Q(?:uestion)?\s*)?(?<!\d){re.escape(number)}(?!\d)\s*[\.\):]",
        re.IGNORECASE,
    )


def _last_non_rejected_mcq_match(
    pattern: re.Pattern[str], text: str
) -> str | None:
    """Return the last MCQ letter whose trailing context is not crossed out."""
    matches = list(pattern.finditer(text))
    survivors: list[str] = []
    for index, match in enumerate(matches):
        # Only inspect context belonging to this selection, not the next one.
        next_start = matches[index + 1].start() if index + 1 < len(matches) else len(text)
        after_end = min(match.end() + _MCQ_REJECTED_LOOKAHEAD_CHARS, next_start)
        after = text[match.end() : after_end]
        if _MCQ_REJECTED_CONTEXT_RE.search(after):
            continue
        survivors.append(match.group(1).upper())
    if not survivors:
        return None
    return survivors[-1]


# Leading answer-label prefix on a single line: "Ans 3 ", "Answer 4:", "3.",
# "Q7)". A bare number NOT followed by [.):] (e.g. "5,000") is never stripped.
_ANSWER_LINE_HEADER_RE = re.compile(
    r"^\s*(?:(?:Ans(?:wer)?|Sol(?:ution)?|Q(?:uestion)?)\s*[-:=]?\s*\d+\s*[\.\):]?|\d+\s*[\.\):])\s*",
    re.IGNORECASE,
)
_TRAILING_REJECTED_MARKER_RE = re.compile(
    r"\s*\(\s*(?:crossed\s*out|cancelled|canceled|struck|strike|rejected)\s*\)\s*$",
    re.IGNORECASE,
)
_STRIKE_SPAN_RE = re.compile(
    r"\[STRIKE\](.*?)(?:\[ENDSTRIKE\]|\[/STRIKE\])",
    re.IGNORECASE | re.DOTALL,
)
_UNCLOSED_STRIKE_RE = re.compile(r"\[STRIKE\].*$", re.IGNORECASE | re.DOTALL)
_STRAY_ENDSTRIKE_RE = re.compile(r"\[ENDSTRIKE\]|\[/STRIKE\]", re.IGNORECASE)
_STRIKE_OPEN_RE = re.compile(r"\[STRIKE\]", re.IGNORECASE)
_STRIKE_CLOSE_ALIAS_RE = re.compile(r"\[/STRIKE\]", re.IGNORECASE)


def canonicalize_strike_tags(text: str) -> str:
    """Rewrite [/STRIKE] to [ENDSTRIKE] so math-repair cannot treat the slash as a fraction."""
    if not text:
        return text
    return _STRIKE_CLOSE_ALIAS_RE.sub("[ENDSTRIKE]", text)


def strip_rejected_spans(line: str) -> str:
    """Remove [STRIKE]...[ENDSTRIKE] contents; leftover is live ink on the line.

    An unclosed [STRIKE] strikes through to the end of the line. A stray
    [ENDSTRIKE] is dropped. Surrounding whitespace is collapsed.
    [/STRIKE] is treated as [ENDSTRIKE] (vision models often emit that closer).
    """
    if not line:
        return ""
    result = canonicalize_strike_tags(line)
    result = _STRIKE_SPAN_RE.sub(" ", result)
    result = _UNCLOSED_STRIKE_RE.sub(" ", result)
    result = _STRAY_ENDSTRIKE_RE.sub(" ", result)
    return re.sub(r"\s+", " ", result).strip()


def _has_strike_span(line: str) -> bool:
    return bool(_STRIKE_OPEN_RE.search(line) or _STRAY_ENDSTRIKE_RE.search(line))


def _strike_span_contents(line: str) -> list[str]:
    line = canonicalize_strike_tags(line)
    contents = [
        match.group(1).strip()
        for match in _STRIKE_SPAN_RE.finditer(line)
        if match.group(1).strip()
    ]
    leftover = _STRIKE_SPAN_RE.sub("", line)
    unclosed = re.search(r"\[STRIKE\](.*)$", leftover, re.IGNORECASE | re.DOTALL)
    if unclosed and unclosed.group(1).strip():
        contents.append(unclosed.group(1).strip())
    return contents


def _live_remainder(line: str) -> str | None:
    """Live text on a line, or None if the line is fully rejected.

    Strike spans: leftover outside the tags is live (empty leftover = rejected).
    Legacy phrase marker with no spans: the whole line is rejected.
    """
    if _has_strike_span(line):
        remainder = strip_rejected_spans(line)
        return remainder or None
    if _MCQ_REJECTED_CONTEXT_RE.search(line):
        return None
    return line


def _rejected_value_sources(line: str) -> list[str]:
    """Ink that should not be chosen as studentAnswer (span interiors / legacy lines)."""
    if _has_strike_span(line):
        return _strike_span_contents(line)
    if _MCQ_REJECTED_CONTEXT_RE.search(line):
        return [line]
    return []


def _answer_value_key(line: str) -> str:
    """Digit/letter-normalized value for comparing answers: '4,000' == '4000'."""
    stripped = _ANSWER_LINE_HEADER_RE.sub("", line)
    stripped = _TRAILING_REJECTED_MARKER_RE.sub("", stripped)
    return re.sub(r"[^0-9a-z]", "", stripped.lower())


def _clean_answer_line(line: str) -> str:
    stripped = _ANSWER_LINE_HEADER_RE.sub("", line)
    return _TRAILING_REJECTED_MARKER_RE.sub("", stripped).strip()


def prefer_final_non_rejected_answer(
    student_answer: str | None,
    student_work: str | None,
) -> str | None:
    """When OCR marked ink as crossed out, return the last live answer value.

    No-op (returns ``student_answer`` unchanged) when neither field contains a
    rejection marker, so unmarked sheets keep byte-identical behavior.
    Strike spans keep live text on the same line; a legacy ``(crossed out)``
    phrase with no spans still rejects the whole line.
    """
    answer = (student_answer or "").strip()
    work = (student_work or "").strip()
    if not _MCQ_REJECTED_CONTEXT_RE.search(f"{answer}\n{work}"):
        return student_answer

    answer_lines = [line.strip() for line in answer.splitlines() if line.strip()]
    work_lines = [line.strip() for line in work.splitlines() if line.strip()]
    live_work = [remainder for line in work_lines if (remainder := _live_remainder(line))]
    live_answer = [remainder for line in answer_lines if (remainder := _live_remainder(line))]
    rejected_work = [
        source
        for line in work_lines
        for source in _rejected_value_sources(line)
    ]

    answer_is_struck = bool(answer) and (
        bool(_MCQ_REJECTED_CONTEXT_RE.search(answer)) or _live_remainder(answer) != answer
    )
    if answer and not answer_is_struck and len(answer_lines) == 1:
        key = _answer_value_key(answer)
        if len(key) < 2:
            return student_answer
        on_rejected = any(key in _answer_value_key(source) for source in rejected_work)
        on_clean = any(key in _answer_value_key(line) for line in live_work)
        if not on_rejected or on_clean:
            return student_answer
        answer_is_struck = True

    if answer and not answer_is_struck and len(answer_lines) <= 1:
        return student_answer

    for source in (live_work, live_answer):
        for line in reversed(source):
            candidate = _clean_answer_line(line)
            if candidate:
                return candidate
    if answer:
        last = answer_lines[-1] if answer_lines else ""
        remainder = _clean_answer_line(strip_rejected_spans(last)) if last else ""
        return remainder or None
    return student_answer


def extract_mcq_choice(text: str | None) -> str | None:
    if not text:
        return None
    stripped = text.strip()
    if not stripped:
        return None
    if stripped in _CIRCLED_OPTION_MAP:
        return _CIRCLED_OPTION_MAP[stripped]
    for pattern in (_MCQ_OPTION_RE, _MCQ_ANSWER_LINE_RE):
        match = pattern.match(stripped)
        if match:
            return match.group(1).upper()
    selected = _last_non_rejected_mcq_match(_MCQ_SELECTED_RE, stripped)
    if selected:
        return selected
    ocr_selected = _last_non_rejected_mcq_match(_OCR_SELECTED_LINE_RE, stripped)
    if ocr_selected:
        return ocr_selected
    numeric = re.match(r"^\(([1-4])\)$", stripped)
    if numeric:
        return numeric.group(1)
    return None


def _collapse_ws_for_compare(text: str) -> str:
    return re.sub(r"\s+", "", text)


def dedupe_text(text: str) -> str:
    if not text:
        return text
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    seen: set[str] = set()
    unique_lines: list[str] = []
    for line in lines:
        if line not in seen:
            seen.add(line)
            unique_lines.append(line)
    result = "\n".join(unique_lines)
    half = len(result) // 2
    if half > 0 and result[:half] == result[half:]:
        return result[:half]
    # Same mirror check after whitespace collapse (OCR reruns with spacing drift).
    if half > 0:
        left, right = result[:half], result[half:]
        left_key = _collapse_ws_for_compare(left)
        if left_key and left_key == _collapse_ws_for_compare(right):
            return left.rstrip()
    return result


def strip_file_wrappers(text: str) -> str:
    if not text:
        return text
    return FILE_WRAPPER_RE.sub("", text).strip()


def prepare_question_paper_ocr_for_extraction(aggregate_text: str) -> str:
    text = strip_file_wrappers(aggregate_text)
    text, _ = _repair_math_notation(text)
    return text


# Line-start top-level headers: "11." / "Q11." / "Question 11." / "24 (A)" / "11.Find".
# Prefix is Q or Question, never Questions ("Questions 1 to 20 carry 1 mark").
# Terminator is . ) : or whitespace+( for OR stems. Digit after "." is a decimal (3.14).
# Do not treat "1 unit = …" as Q1 (number + arbitrary whitespace is not a header).
_TOP_LEVEL_HEADER_RE = re.compile(
    r"^(?P<indent>[ \t]*)(?:(?:Q(?![a-zA-Z])|Question(?![a-zA-Z]))[ \t]*)?"
    r"(?P<num>\d+)(?!\d)"
    r"(?:[ \t]*[.\):](?!\d)|[ \t]+(?=\())",
    re.MULTILINE | re.IGNORECASE,
)
_PAPER_CLOSER_RE = re.compile(
    r"(?is)(?:\n|\A)[ \t]*(?:all the best!?|best of luck!?|"
    r"end of (?:the )?(?:question )?paper|thank you)[ \t!.]*\s*$"
)
_MIN_RECOVERED_BODY = 25
RECOVERED_FROM_OCR_ISSUE = "Recovered from OCR after missing in initial extract"

# Line-start sub-parts. Letters are case-sensitive so "(A)" is not "(a)".
_LINE_LETTER_SUBPART_RE = re.compile(r"(?m)^[ \t]*\(?\s*([a-d])\s*\)[ \t.:]*")
_LINE_ROMAN_SUBPART_RE = re.compile(
    r"(?m)^[ \t]*\(\s*(i{1,3}|iv|v|vi{0,3}|ix|x)\s*\)",
    re.IGNORECASE,
)
_LETTER_PRESENT_RE = re.compile(r"\(?\s*([a-d])\s*\)")
_ROMAN_PRESENT_RE = re.compile(
    r"\(\s*(i{1,3}|iv|v|vi{0,3}|ix|x)\s*\)",
    re.IGNORECASE,
)


def _iter_top_level_headers(text: str):
    """Yield header matches in document order."""
    if not text:
        return
    yield from _TOP_LEVEL_HEADER_RE.finditer(text)


def _body_after_header(text: str, match: re.Match[str]) -> str:
    nxt = _TOP_LEVEL_HEADER_RE.search(text, match.end())
    end = nxt.start() if nxt else len(text)
    body = text[match.end() : end].strip()
    if nxt is None:
        body = _PAPER_CLOSER_RE.sub("", body).strip()
    return body


def _header_matches_for(text: str, number: str) -> list[re.Match[str]]:
    return [match for match in _iter_top_level_headers(text) if match.group("num") == number]


def _slice_map_first_hits(text: str) -> dict[str, str]:
    """First line-start hit per parent → body through the next header."""
    slices: dict[str, str] = {}
    if not text or not text.strip():
        return slices
    for match in _iter_top_level_headers(text):
        number = match.group("num")
        if number in slices:
            continue
        body = _body_after_header(text, match)
        if body:
            slices[number] = body
    return slices


def inventoried_parent_numbers(
    ocr_text: str,
    layout_text: str | None = None,
) -> list[str]:
    """Unique parent numbers: OCR document order, then layout-only numbers."""
    ordered: list[str] = []
    seen: set[str] = set()
    for match in _iter_top_level_headers(ocr_text or ""):
        number = match.group("num")
        if number in seen:
            continue
        seen.add(number)
        ordered.append(number)
    if layout_text:
        for match in _iter_top_level_headers(layout_text):
            number = match.group("num")
            if number in seen:
                continue
            seen.add(number)
            ordered.append(number)
    return ordered


def split_ocr_top_level_questions(ocr_text: str) -> list[tuple[str, str]]:
    """Return [(number, body)] for top-level numbered blocks in OCR."""
    text = prepare_question_paper_ocr_for_extraction(ocr_text)
    if not text.strip():
        return []
    slices = _slice_map_first_hits(text)
    ordered = inventoried_parent_numbers(text)
    return [(number, slices[number]) for number in ordered if number in slices]


def _header_line_re(number: str) -> re.Pattern[str]:
    return re.compile(
        rf"(?m)^[ \t]*(?:(?:Q(?![a-zA-Z])|Question(?![a-zA-Z]))[ \t]*)?"
        rf"{re.escape(number)}(?!\d)"
        rf"(?:[ \t]*[.\):](?!\d)|[ \t]+(?=\())",
        re.IGNORECASE,
    )


def _present_parent_numbers(items: list[ExtractedQuestion]) -> set[str]:
    present: set[str] = set()
    for item in items:
        for candidate in (
            item.originalQuestionNumber,
            item.questionNumber,
            _parent_question_number(item.originalQuestionNumber or ""),
            _parent_question_number(item.questionNumber or ""),
        ):
            if candidate:
                present.add(_parent_question_number(str(candidate)))
    return present


def _is_ungradable_header_body(text: str) -> bool:
    """Exam title/instruction blocks only — not the broader passage-only heuristic.

    ``is_title_or_header_question`` also treats long stems without '?' as
    passages, which would drop recovered construction items like
    "Draw a quadrilateral…".
    """
    stripped = (text or "").strip()
    if not stripped:
        return True
    if re.search(r"\bMM\s*:", stripped, re.IGNORECASE) and not re.search(
        r"\\frac|\\sin|\\cos|\\tan|\\log|=\s*[^=]",
        stripped,
    ):
        return True
    if (
        re.search(r"\b(test|examination|question\s*paper)\b", stripped, re.IGNORECASE)
        and "?" not in stripped
        and not _QUESTION_VERB_RE.search(stripped)
    ):
        return True
    if _is_short_subject_title(stripped):
        return True
    return False


def _acceptable_recovered_body(body: str) -> str | None:
    stripped = (body or "").strip()
    if len(stripped) < _MIN_RECOVERED_BODY:
        return None
    if _is_ungradable_header_body(stripped):
        return None
    return stripped


def _first_acceptable_body(text: str, number: str) -> str | None:
    """Prefer the first header hit that looks like a real question, not instructions."""
    for match in _header_matches_for(text, number):
        accepted = _acceptable_recovered_body(_body_after_header(text, match))
        if accepted:
            return accepted
    return None


def _recover_body_for_parent(
    number: str,
    ocr_text: str,
    layout_text: str | None,
) -> str | None:
    if _header_matches_for(ocr_text, number):
        return _first_acceptable_body(ocr_text, number)
    if layout_text:
        return _first_acceptable_body(layout_text, number)
    return None


def _crop_swallowed_header(items: list[ExtractedQuestion], recovered_n: str) -> None:
    """If parent n-1's body contains a line-start header for n, crop it there."""
    try:
        prev = str(int(recovered_n) - 1)
    except ValueError:
        return
    pattern = _header_line_re(recovered_n)
    for item in items:
        parent = _parent_question_number(
            item.originalQuestionNumber or item.questionNumber or ""
        )
        if parent != prev:
            continue
        question = item.question or ""
        match = pattern.search(question)
        if match:
            item.question = question[: match.start()].rstrip()
            continue
        passage = item.passage or ""
        if passage:
            match = pattern.search(passage)
            if match:
                item.passage = passage[: match.start()].rstrip() or None


def _sort_extracted_by_parent(items: list[ExtractedQuestion]) -> list[ExtractedQuestion]:
    def sort_key(item: ExtractedQuestion) -> tuple[int, str]:
        raw = _parent_question_number(item.originalQuestionNumber or item.questionNumber or "")
        try:
            return (int(raw), raw)
        except ValueError:
            return (10_000, raw)

    return sorted(items, key=sort_key)


def ensure_top_level_question_coverage(
    ocr_text: str,
    items: list[ExtractedQuestion],
    layout_text: str | None = None,
) -> list[ExtractedQuestion]:
    """Append missing top-level numbered questions from OCR (layout as fallback).

    Additive only: never replace an LLM item, never invent a number with no header,
    never fill headerless gaps in range(lo, hi).
    """
    ocr_text = ocr_text or ""
    layout_text = layout_text or None
    present = _present_parent_numbers(items)
    merged = list(items)

    for number in inventoried_parent_numbers(ocr_text, layout_text):
        if number in present:
            continue
        body = _recover_body_for_parent(number, ocr_text, layout_text)
        if not body:
            continue
        _crop_swallowed_header(merged, number)
        merged.append(
            ExtractedQuestion(
                questionNumber=number,
                originalQuestionNumber=number,
                questionLabel=f"Q{number}",
                question=body,
                passage=None,
                confidence=0.75,
                validationIssues=[RECOVERED_FROM_OCR_ISSUE],
            )
        )
        present.add(number)

    return _sort_extracted_by_parent(merged)


def _ordered_unique_labels(matches: list[re.Match[str]]) -> list[tuple[str, int]]:
    ordered: list[tuple[str, int]] = []
    seen: set[str] = set()
    for match in matches:
        label = match.group(1).lower()
        if label in seen:
            continue
        seen.add(label)
        ordered.append((label, match.start()))
    return ordered


def _missing_suffix_start(
    source_labels: list[tuple[str, int]],
    present: set[str],
) -> int | None:
    """Index of the first missing source label if the hole is a pure suffix."""
    if not source_labels:
        return None
    missing = [index for index, (label, _) in enumerate(source_labels) if label not in present]
    if not missing:
        return None
    first = missing[0]
    if missing != list(range(first, len(source_labels))):
        return None
    return first


def _append_if_new_tail(item: ExtractedQuestion, tail: str) -> bool:
    snippet = re.sub(r"\s+", " ", tail.strip())[:40].strip()
    body = item.question or ""
    if snippet and snippet in re.sub(r"\s+", " ", body):
        return False
    item.question = f"{body.rstrip()}\n{tail.strip()}".strip()
    return True


def _source_slice_for_parent(
    number: str,
    ocr_text: str,
    layout_text: str | None,
) -> str:
    matches = _header_matches_for(ocr_text, number)
    if matches:
        return _body_after_header(ocr_text, matches[0])
    if layout_text:
        layout_matches = _header_matches_for(layout_text, number)
        if layout_matches:
            return _body_after_header(layout_text, layout_matches[0])
    return ""


def complete_truncated_subparts(
    ocr_text: str,
    items: list[ExtractedQuestion],
    layout_text: str | None = None,
) -> list[ExtractedQuestion]:
    """Append a truncated (b)/(ii)/(B) suffix onto an existing parent. Never a new parent."""
    from app.or_choice import _STANDALONE_OR_RE, detect_or_branches, _looks_like_mcq

    if not items:
        return items

    groups: dict[str, list[int]] = {}
    for index, item in enumerate(items):
        parent = _parent_question_number(
            item.originalQuestionNumber or item.questionNumber or ""
        )
        groups.setdefault(parent, []).append(index)

    for parent, indices in groups.items():
        group_items = [items[i] for i in indices]
        if all(RECOVERED_FROM_OCR_ISSUE in (item.validationIssues or []) for item in group_items):
            continue
        target_index = next(
            (
                i
                for i in reversed(indices)
                if RECOVERED_FROM_OCR_ISSUE not in (items[i].validationIssues or [])
            ),
            None,
        )
        if target_index is None:
            continue
        target = items[target_index]
        source = _source_slice_for_parent(parent, ocr_text or "", layout_text)
        if not source:
            continue
        extract_body = "\n".join(
            format_question_text(item.passage, item.question) for item in group_items
        )
        if _looks_like_mcq(source) or _looks_like_mcq(extract_body):
            continue

        letter_source = _ordered_unique_labels(list(_LINE_LETTER_SUBPART_RE.finditer(source)))
        letter_present = {m.group(1).lower() for m in _LETTER_PRESENT_RE.finditer(extract_body)}
        suffix_at = _missing_suffix_start(letter_source, letter_present)
        if suffix_at is not None:
            tail = source[letter_source[suffix_at][1] :].strip()
            if tail:
                _append_if_new_tail(target, tail)
                continue

        roman_source = _ordered_unique_labels(list(_LINE_ROMAN_SUBPART_RE.finditer(source)))
        roman_present = {m.group(1).lower() for m in _ROMAN_PRESENT_RE.finditer(extract_body)}
        suffix_at = _missing_suffix_start(roman_source, roman_present)
        if suffix_at is not None:
            tail = source[roman_source[suffix_at][1] :].strip()
            if tail:
                _append_if_new_tail(target, tail)
                continue

        if not detect_or_branches(source) or detect_or_branches(target.question):
            continue
        or_match = _STANDALONE_OR_RE.search(source)
        if not or_match:
            continue
        tail = source[or_match.start() :].strip()
        if tail:
            _append_if_new_tail(target, tail)

    return items


def _normalize_answer_ocr_whitespace(text: str) -> str:
    """Tabs → space; collapse runs of spaces; preserve newlines."""
    if not text:
        return text
    lines: list[str] = []
    for line in text.splitlines():
        line = line.replace("\t", " ")
        line = re.sub(r" {2,}", " ", line)
        lines.append(line)
    # Preserve a trailing newline if the original had one.
    normalized = "\n".join(lines)
    if text.endswith("\n") and not normalized.endswith("\n"):
        normalized += "\n"
    return normalized


def prepare_answer_sheet_ocr_for_extraction(aggregate_text: str) -> str:
    """Clean answer-sheet OCR for extract: tag-aware math repair.

    ``[DIAGRAM]`` bodies are frozen (no LaTeX injection into prose).
    ``[TEXT]`` / untagged ``raw`` segments get whitespace normalize + math repair
    per segment so ``\\frac`` short-circuits do not span the whole aggregate.
    """
    from app.answer_ocr_blocks import (
        parse_answer_sheet_ocr_blocks,
        render_answer_sheet_ocr_blocks,
    )

    text = strip_file_wrappers(aggregate_text)
    if not text:
        return text

    blocks = parse_answer_sheet_ocr_blocks(text)
    for block in blocks:
        if block.kind == "diagram":
            continue
        body = _normalize_answer_ocr_whitespace(block.body)
        body, _ = _repair_math_notation(body)
        block.body = body
    return render_answer_sheet_ocr_blocks(blocks)


def parent_question_number(question_number: str) -> str:
    match = _PARENT_NUMBER_RE.match(question_number.strip())
    return match.group(1) if match else question_number.strip()


def _parent_question_number(question_number: str) -> str:
    return parent_question_number(question_number)


def _has_subpart_label(question_number: str, question_label: str) -> bool:
    combined = f"{question_number} {question_label}"
    return bool(_SUBPART_RE.search(combined))


_DOUBLE_BRACE_RE = re.compile(r"\{\{([^{}]+)\}\}")

def _repair_double_braces(text: str) -> tuple[str, bool]:
    if not text or "{{" not in text:
        return text, False
    result, count = _DOUBLE_BRACE_RE.subn(r"{\1}", text)
    return result, count > 0


def _looks_like_passage_only(text: str) -> bool:
    stripped = text.strip()
    if len(stripped) < 80:
        return False
    if "?" in stripped:
        return False
    if _QUESTION_VERB_RE.search(stripped):
        return False
    if _IF_THEN_RE.search(stripped):
        return False
    if _MCQ_OPTIONS_RE.search(stripped):
        return False
    if re.search(r"\\frac|\\sin|\\cos|\\tan|\\log|=\s*[^=]", stripped):
        return False
    # MCQ stems often end with a copula ("… is", "… are", "… is equal to") and
    # omit "?" / options when those live in a separate field. Do not treat them
    # as exam headers — that false-fires should_remap_answer_slices.
    if re.search(
        r"(?:\bis\s+equal\s+to|\bwill\s+be|\bare|\bis)\s*:?\s*$",
        stripped,
        re.IGNORECASE,
    ):
        return False
    return True


_SUBJECT_TITLE_RE = re.compile(
    r"\b(mathematics|maths|physics|science)\b",
    re.IGNORECASE,
)
_HAS_MATH_RE = re.compile(r"\\frac|\\sin|\\cos|\\tan|\\log|=\s*[^=]|\$[^$]+\$|\\\(|\\\[")


def _is_short_subject_title(stripped: str) -> bool:
    if len(stripped) >= 220:
        return False
    if _HAS_MATH_RE.search(stripped) or "?" in stripped:
        return False
    if _QUESTION_VERB_RE.search(stripped):
        return False
    return bool(_SUBJECT_TITLE_RE.search(stripped))


def is_title_or_header_question(question: ExtractedQuestion) -> bool:
    """True for exam headers / title blocks that are not gradable questions."""
    text = format_question_text(question.passage, question.question)
    stripped = text.strip()
    if not stripped:
        return True
    if _looks_like_passage_only(stripped):
        return True
    if re.search(r"\bMM\s*:", stripped, re.IGNORECASE) and not re.search(
        r"\\frac|\\sin|\\cos|\\tan|\\log|=\s*[^=]",
        stripped,
    ):
        return True
    if (
        re.search(r"\b(test|examination|question\s*paper)\b", stripped, re.IGNORECASE)
        and "?" not in stripped
        and not _QUESTION_VERB_RE.search(stripped)
    ):
        return True
    if _is_short_subject_title(stripped):
        return True
    return False


def gradable_questions(questions: list[ExtractedQuestion]) -> list[ExtractedQuestion]:
    return [question for question in questions if not is_title_or_header_question(question)]


def should_remap_answer_slices(questions: list[ExtractedQuestion]) -> bool:
    """Only remap when setup still contains non-gradable header rows."""
    gradable = gradable_questions(questions)
    return bool(gradable) and len(gradable) < len(questions)


def normalize_question_only_setup(setup: QuestionOnlySetup) -> QuestionOnlySetup:
    """Drop title/header rows and renumber gradable questions 1…n."""
    gradable = gradable_questions(setup.questions)
    if len(gradable) == len(setup.questions):
        return setup

    marks_by_number = {
        normalize_question_number(mark.questionNumber): mark.maxMarks
        for mark in setup.marks
    }
    new_questions: list[ExtractedQuestion] = []
    new_marks: list[QuestionMarks] = []
    for index, question in enumerate(gradable, start=1):
        number = str(index)
        new_questions.append(
            question.model_copy(update={"questionNumber": number, "questionLabel": f"Q{number}"})
        )
        original = normalize_question_number(question.questionNumber)
        new_marks.append(
            QuestionMarks(
                questionNumber=number,
                maxMarks=marks_by_number.get(original, 1),
            )
        )
    return QuestionOnlySetup(questions=new_questions, marks=new_marks)


def _repair_math_symbols(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    repaired = text
    changed = False
    if "π" in repaired:
        repaired = repaired.replace("π", r"\pi")
        changed = True

    def _trig_n_to_pi(match: re.Match[str]) -> str:
        return f"{match.group(1)} \\pi"

    new_repaired, count = _TRIG_N_RE.subn(_trig_n_to_pi, repaired)
    if count:
        repaired = new_repaired
        changed = True

    def _trig_pi_word_to_latex(match: re.Match[str]) -> str:
        return f"{match.group(1)} \\pi"

    new_repaired, count = _TRIG_PI_WORD_RE.subn(_trig_pi_word_to_latex, repaired)
    if count:
        repaired = new_repaired
        changed = True

    new_repaired, count = _LOG_MISREAD_RE.subn("log", repaired)
    if count:
        repaired = new_repaired
        changed = True
    return repaired, changed


def _repair_nested_exponents(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    changed = False

    def _replace(match: re.Match[str]) -> str:
        nonlocal changed
        base = match.group(1)
        inner = match.group(2).strip()
        inner_fixed = re.sub(r"\^(\w+)", r"^{\1}", inner)
        changed = True
        return f"{base}^{{{inner_fixed}}}"

    result = _NESTED_EXP_RE.sub(_replace, text)
    return result, changed


def _repair_sqrt_notation(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    changed = False
    result = re.sub(r"√\s*\(", "sqrt(", text)
    if result != text:
        changed = True

    def _sqrt_paren(match: re.Match[str]) -> str:
        nonlocal changed
        changed = True
        return rf"\sqrt{{{match.group(1).strip()}}}"

    result, count = _SQRT_PAREN_RE.subn(_sqrt_paren, result)
    if count:
        changed = True

    def _sqrt_unicode(match: re.Match[str]) -> str:
        nonlocal changed
        changed = True
        return rf"\sqrt{{{match.group(1).strip()}}}"

    result, count = _SQRT_UNICODE_RE.subn(_sqrt_unicode, result)
    if count:
        changed = True
    return result, changed


def _repair_bare_fractions(text: str) -> tuple[str, bool]:
    if not text or r"\frac" in text:
        return text, False
    changed = False

    def _paren_frac(match: re.Match[str]) -> str:
        nonlocal changed
        changed = True
        num = match.group(1).strip()
        den = match.group(2).strip()
        return rf"\frac{{({num})}}{{{den}}}"

    result = re.sub(
        r"\(([^)]+)\)\s*/\s*([a-zA-Z0-9\\^_{}\s]+)",
        _paren_frac,
        text,
    )

    def _frac(match: re.Match[str]) -> str:
        nonlocal changed
        num = match.group(1).strip()
        den = match.group(2).strip()
        if num.startswith(r"\frac") or den.startswith(r"\frac"):
            return match.group(0)
        if not re.search(r"[\\^0-9]", num + den):
            return match.group(0)
        changed = True
        return rf"\frac{{{num}}}{{{den}}}"

    result = _BARE_FRAC_RE.sub(_frac, result)
    return result, changed


def _repair_bare_trig(text: str) -> tuple[str, bool]:
    if not text:
        return text, False

    def _trig(match: re.Match[str]) -> str:
        fn = match.group(1).lower()
        if match.group(2) == "(":
            return rf"\{fn}("
        return rf"\{fn} {match.group(3)}"

    result, count = _BARE_TRIG_RE.subn(_trig, text)
    return result, count > 0


def _repair_trailing_delimiters(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    result, count1 = _TRAILING_BEFORE_CLOSE_RE.subn(r"\\)", text)
    result, count2 = _TRAILING_BEFORE_BRACKET_CLOSE_RE.subn(r"\\]", result)
    return result, (count1 + count2) > 0


def _repair_invalid_latex_commands(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    result, count1 = _LOG_X_RE.subn(r"\\log x", text)
    result, count2 = _LN_X_RE.subn(r"\\ln x", result)
    return result, (count1 + count2) > 0


def _close_unclosed_inline_delimiters(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    lines = text.split("\n")
    changed = False
    repaired_lines: list[str] = []
    for line in lines:
        opens = line.count(r"\(")
        closes = line.count(r"\)")
        if opens > closes:
            line = line + r"\)" * (opens - closes)
            changed = True
        repaired_lines.append(line)
    return "\n".join(repaired_lines), changed


def _repair_dollar_delimiters(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    result, count = _DOLLAR_INLINE_RE.subn(r"\\(\1\\)", text)
    return result, count > 0


def _remove_extra_closing_braces(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    depth = 0
    result_chars: list[str] = []
    changed = False
    for ch in text:
        if ch == "{":
            depth += 1
            result_chars.append(ch)
            continue
        if ch == "}":
            if depth == 0:
                changed = True
                continue
            depth -= 1
            result_chars.append(ch)
            continue
        result_chars.append(ch)
    return "".join(result_chars), changed


def _looks_like_mcq_row(content: str) -> bool:
    if _MCQ_TEXT_LABEL_RE.search(content):
        return True
    return len(_MCQ_PAREN_LABEL_RE.findall(content)) >= 2


def _split_mcq_parts(content: str) -> list[str] | None:
    trimmed = content.strip()
    if not _looks_like_mcq_row(trimmed):
        return None

    if r"\qquad" in trimmed:
        parts = [part.strip() for part in re.split(r"\\qquad+", trimmed) if part.strip()]
        if len(parts) >= 2:
            return parts

    paren_parts = re.split(r"\s+(?=\([a-dA-D]\)\s)", trimmed)
    paren_parts = [part.strip() for part in paren_parts if part.strip()]
    if len(paren_parts) >= 2:
        return paren_parts

    text_parts = re.split(r"\s+(?=\\text\{[a-dA-D]\})", trimmed)
    text_parts = [part.strip() for part in text_parts if part.strip()]
    if len(text_parts) >= 2:
        return text_parts

    return None


def _repair_stray_text_braces(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    result, count = _STRAY_TEXT_BRACE_RE.subn(r"\\text{\1}", text)
    result, closed_count = _STRAY_BRACE_AFTER_CLOSE_RE.subn(r"\1", result)
    return result, count + closed_count > 0


def _outer_inline_math_spans_whole(text: str) -> bool:
    """True when the leading \\( is closed by the final \\)."""
    if not (text.startswith(r"\(") and text.endswith(r"\)")):
        return False
    depth = 0
    index = 0
    while index < len(text):
        if text.startswith(r"\(", index):
            depth += 1
            index += 2
            continue
        if text.startswith(r"\)", index):
            depth -= 1
            index += 2
            if depth == 0:
                # Closed before the end means a sibling span follows.
                return index == len(text)
            if depth < 0:
                return False
            continue
        index += 1
    return False


def _flatten_nested_inline_math(part: str) -> str:
    """Peel repeated outer \\( ... \\) wrappers until stable.

    Depth-aware: peeling `\\(a\\) \\qquad \\(b\\)` would steal the closer that
    belongs to the first option and leave the rest unrenderable.
    """
    trimmed = part.strip()
    for _ in range(6):
        if not _outer_inline_math_spans_whole(trimmed):
            break
        inner = trimmed[2:-2].strip()
        if inner == trimmed:
            break
        trimmed = inner
    return trimmed


def _drop_unmatched_inline_math(text: str) -> str:
    """Delete only those \\( / \\) that have no partner, wherever they sit."""
    open_stack: list[int] = []
    drop: set[int] = set()
    index = 0
    while index < len(text):
        if text.startswith(r"\(", index):
            open_stack.append(index)
            index += 2
            continue
        if text.startswith(r"\)", index):
            if open_stack:
                open_stack.pop()
            else:
                drop.add(index)
            index += 2
            continue
        index += 1
    drop.update(open_stack)
    if not drop:
        return text

    chars: list[str] = []
    index = 0
    while index < len(text):
        if index in drop:
            index += 2
            continue
        chars.append(text[index])
        index += 1
    return "".join(chars)


def strip_latex_debris(text: str) -> str:
    """Remove debris KaTeX refuses to parse: stray leading braces, unpaired
    inline-math delimiters, and dangling `\\(` / `\\text{` tails."""
    result = text.strip()
    for _ in range(6):
        candidate = _LEADING_STRAY_BRACE_RE.sub("", result)
        candidate = _TRAILING_OPEN_TEXT_RE.sub("", candidate)
        candidate = _TRAILING_OPEN_MATH_RE.sub("", candidate)
        candidate = _drop_unmatched_inline_math(candidate).strip()
        if candidate == result:
            break
        result = candidate
    return result


def _wrap_mcq_option_part(part: str) -> str:
    """Leave labels outside math; wrap only the option expression."""
    cleaned = _STRAY_TEXT_BRACE_RE.sub(r"\\text{\1}", _flatten_nested_inline_math(part))
    cleaned = _STRAY_BRACE_AFTER_CLOSE_RE.sub(r"\1", cleaned)
    # Nested wraps leave half-delimiters on the split parts; drop them before
    # locating the label so the rewrapped option is always balanced.
    cleaned = strip_latex_debris(cleaned)
    if not cleaned:
        return cleaned
    if cleaned.startswith(r"\(") and cleaned.endswith(r"\)"):
        # Already a single balanced wrap with no further nesting of option labels.
        return cleaned

    match = re.match(
        r"^(?P<stem>.*?)"
        r"(?P<label>\([a-dA-D]\)|[a-dA-D]\)|\\text\{[a-dA-D]\})"
        r"\s*(?P<math>.*)$",
        cleaned,
        flags=re.DOTALL,
    )
    if not match:
        if cleaned.startswith(r"\(") and cleaned.endswith(r"\)"):
            return cleaned
        return rf"\({cleaned}\)"

    stem = strip_latex_debris(match.group("stem") or "")
    label = match.group("label")
    math = strip_latex_debris(_flatten_nested_inline_math(match.group("math") or ""))
    if not math:
        prefix = f"{stem} " if stem else ""
        return f"{prefix}{label}".strip()
    if math.startswith(r"\(") and math.endswith(r"\)"):
        wrapped = math
    else:
        wrapped = rf"\({math}\)"
    prefix = f"{stem} " if stem else ""
    return f"{prefix}{label} {wrapped}".strip()


def _repair_mcq_options_line(text: str) -> tuple[str, bool]:
    if not text:
        return text, False

    trimmed = text.strip()
    content = trimmed
    # Only peel a single outer wrap when the interior has no other \(\).
    if content.startswith(r"\(") and content.endswith(r"\)"):
        inner = content[2:-2]
        if r"\(" not in inner and r"\)" not in inner:
            content = inner.strip()

    parts = _split_mcq_parts(content) or _split_mcq_parts(trimmed)
    if not parts:
        repaired, changed = _repair_stray_text_braces(text)
        return repaired, changed

    repaired_parts = [_wrap_mcq_option_part(part) for part in parts]
    repaired = " \\qquad ".join(repaired_parts)
    return repaired, repaired != trimmed


_MD_TABLE_LINE_RE = re.compile(r"^\s*\|.+\|\s*$")
_MD_SEP_LINE_RE = re.compile(r"^\s*\|?\s*:?-{2,}")
_TABULAR_LINE_RE = re.compile(r"\\begin\{tabular|\\end\{tabular|\\hline\b")


def _is_table_markup_line(line: str) -> bool:
    stripped = line.strip()
    if not stripped:
        return False
    if stripped.upper() in {"[TABLE]", "[/TABLE]"} or stripped.upper().startswith("[TABLE]"):
        return True
    if _MD_TABLE_LINE_RE.match(stripped) or _MD_SEP_LINE_RE.match(stripped):
        return True
    if _TABULAR_LINE_RE.search(stripped):
        return True
    return False


def _repair_math_notation_body(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    result = text
    any_changed = False
    for repair_fn in (
        _repair_double_braces,
        _repair_trailing_delimiters,
        _repair_invalid_latex_commands,
        _repair_dollar_delimiters,
        _repair_stray_text_braces,
        _repair_mcq_options_line,
        _repair_nested_exponents,
        _repair_sqrt_notation,
        _repair_math_symbols,
        _repair_bare_fractions,
        _repair_bare_trig,
        _remove_extra_closing_braces,
        _close_unclosed_inline_delimiters,
    ):
        result, changed = repair_fn(result)
        any_changed = any_changed or changed
    return result, any_changed


def _repair_math_notation(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    lines = text.split("\n")
    if not any(_is_table_markup_line(line) for line in lines):
        return _repair_math_notation_body(text)
    out: list[str] = []
    any_changed = False
    for line in lines:
        if _is_table_markup_line(line):
            out.append(line)
            continue
        repaired, changed = _repair_math_notation_body(line)
        any_changed = any_changed or changed
        out.append(repaired)
    return "\n".join(out), any_changed


def restructure_case_studies(
    questions: list[ExtractedQuestion],
) -> list[ExtractedQuestion]:
    if len(questions) < 2:
        return questions
    result = [question.model_copy(deep=True) for question in questions]
    by_parent: dict[str, list[int]] = {}
    for index, question in enumerate(result):
        parent = _parent_question_number(question.questionNumber)
        by_parent.setdefault(parent, []).append(index)
    for indices in by_parent.values():
        if len(indices) < 2:
            continue
        subpart_indices = [
            i
            for i in indices
            if _has_subpart_label(result[i].questionNumber, result[i].questionLabel)
        ]
        if len(subpart_indices) < 2:
            continue
        passage = next((result[i].passage for i in indices if result[i].passage), None)
        first_idx = subpart_indices[0]
        if not passage and _looks_like_passage_only(result[first_idx].question):
            passage = result[first_idx].question.strip()
            result[first_idx].question = ""
        if passage:
            for idx in subpart_indices:
                result[idx].passage = passage
    return result


def normalize_question_text(text: str) -> tuple[str, bool]:
    if not text:
        return text, False
    result = strip_file_wrappers(text)
    result = canonicalize_strike_tags(result)
    result = dedupe_text(result)
    result, repaired = _repair_math_notation(result)
    return result, repaired


def looks_like_student_work(text: str | None) -> bool:
    if not text:
        return False
    from app.answer_ocr_blocks import has_answer_sheet_ocr_tags, text_bodies_only

    # When tagged OCR is present, score only [TEXT] interiors so diagram prose
    # (or spurious \\frac injected into diagrams) cannot fake "student work".
    if has_answer_sheet_ocr_tags(text):
        stripped = text_bodies_only(text).strip()
        if not stripped:
            return False
    else:
        stripped = text.strip()
    if extract_mcq_choice(stripped):
        return False
    if _MCQ_ANSWER_LINE_RE.match(stripped):
        return False
    if _OCR_SELECTED_LINE_RE.search(stripped):
        return False
    lower = stripped.lower()
    if (
        stripped.count("=") >= 2
        or "∴" in stripped
        or "=>" in stripped
        or any(word in lower for word in ["lhs", "rhs", "therefore", "hence", "solution"])
    ):
        return True
    if any(token in stripped for token in [r"\frac", r"\sqrt", r"\pi", "π", "^", "_"]):
        return True
    if re.search(r"[+\-×÷*/]", stripped) and re.search(r"\d", stripped):
        if stripped.count("=") >= 1 or len(stripped.splitlines()) >= 2:
            return True
    if re.search(r"\bstep\s*\d+\b", lower) or re.search(r"\([ivx]+\)", lower):
        return True
    lines = [line.strip() for line in stripped.splitlines() if line.strip()]
    if len(lines) >= 3 and re.search(r"\d", stripped) and re.search(r"[+\-*/=]", stripped):
        return True
    return False


def normalize_extraction(item: ExtractedStudentAnswer) -> ExtractedStudentAnswer:
    from app.answer_ocr_blocks import has_diagram_answer

    student_work = item.studentWork
    question = item.question or ""
    if student_work:
        student_work = dedupe_text(student_work)
        student_work, _ = normalize_question_text(student_work)
    if item.studentAnswer:
        repaired_answer, _ = normalize_question_text(item.studentAnswer)
        item.studentAnswer = repaired_answer
    if student_work and question and student_work.strip() == question.strip():
        student_work = None
        item.hasStudentWork = False
    if (
        student_work
        and not looks_like_student_work(student_work)
        and len(student_work) < 40
        and not has_diagram_answer(student_work)
    ):
        item.hasStudentWork = False
    item.studentWork = student_work
    if not item.hasStudentWork:
        item.studentWork = student_work if student_work else None
        if not item.studentAnswer and student_work:
            choice = extract_mcq_choice(student_work)
            if choice:
                item.studentAnswer = choice
                item.studentWork = None
                item.hasStudentWork = False
            elif (
                len(student_work.strip()) <= 60
                and not looks_like_student_work(student_work)
                and not has_diagram_answer(student_work)
            ):
                item.studentAnswer = student_work.strip()
                item.studentWork = None
    if not item.studentAnswer and student_work:
        # Prefer full-text last-non-rejected MCQ over first matching line.
        choice = extract_mcq_choice(student_work)
        if choice:
            item.studentAnswer = choice
    if item.studentWork and item.studentWork.strip():
        item.hasStudentWork = True
    elif not item.studentWork and item.studentAnswer and extract_mcq_choice(item.studentAnswer):
        item.hasStudentWork = False
    # Crossed-out rewrite (marker-gated no-op otherwise): the final answer is
    # the last unstruck line, mirroring _last_non_rejected_mcq_match for MCQ.
    if not (item.studentAnswer and extract_mcq_choice(item.studentAnswer)):
        preferred = prefer_final_non_rejected_answer(item.studentAnswer, item.studentWork)
        if preferred != item.studentAnswer:
            item.studentAnswer = preferred
    return item


def format_question_text(passage: str | None, question: str | None) -> str:
    parts: list[str] = []
    if passage and passage.strip():
        parts.append(passage.strip())
    if question and question.strip():
        parts.append(question.strip())
    return "\n\n".join(parts)


def format_prompt_template(template: str, **fields: object) -> str:
    """Substitute `{field}` placeholders without interpreting other braces (LaTeX/OCR).

    Prefer this over str.format() for prompts that embed math/OCR text. Templates
    that still use ``{{`` / ``}}`` for literal braces (str.format style) are
    normalized to single braces before values are inserted, so OCR/LaTeX braces
    in field values are preserved exactly.
    """
    tokens: dict[str, str] = {}
    rendered = template
    for key, value in fields.items():
        token = f"__PROMPT_FIELD_{key}__"
        tokens[token] = str(value if value is not None else "")
        rendered = rendered.replace("{" + key + "}", token)
    rendered = rendered.replace("{{", "{").replace("}}", "}")
    for token, value in tokens.items():
        rendered = rendered.replace(token, value)
    return rendered


def validate_question_only_setup(setup: QuestionOnlySetup) -> None:
    if not setup.questions:
        raise ValueError("At least one question is required")
    marks_by_number = {normalize_question_number(m.questionNumber): m for m in setup.marks}
    if not marks_by_number:
        raise ValueError("Max marks must be set for every question")
    for question in setup.questions:
        key = normalize_question_number(question.questionNumber)
        mark = marks_by_number.get(key)
        if mark is None:
            raise ValueError(f"No max marks set for question {question.questionNumber}")
        if mark.maxMarks <= 0:
            raise ValueError(
                f"Max marks for question {question.questionNumber} must be greater than 0"
            )
    question_keys = {normalize_question_number(q.questionNumber) for q in setup.questions}
    for mark in setup.marks:
        key = normalize_question_number(mark.questionNumber)
        if key not in question_keys:
            raise ValueError(f"Unknown question number in marks: {mark.questionNumber}")
