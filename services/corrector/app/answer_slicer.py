"""OCR-anchored answer slicing: legacy flat headers + tagged block-first path."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass

from app.answer_ocr_blocks import has_answer_sheet_ocr_tags, parse_answer_sheet_ocr_blocks
from app.schemas import ExtractedQuestion
from app.utils import (
    gradable_questions,
    normalize_question_number,
    parent_question_number,
    should_remap_answer_slices,
)

logger = logging.getLogger(__name__)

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

# Block-start only (tagged path). Prefixes: Ans/Answer/Sol/Solution/Q/Question/bare.
_BLOCK_HEADER_PREFIX = (
    r"(?:Ans(?:wer)?|Sol(?:ution)?|Q(?:uestion)?)\s*:?\s*"
)
_BLOCK_SUBPART_HEADER_RE = re.compile(
    rf"^\s*(?:\\[\[\(])?\s*(?:{_BLOCK_HEADER_PREFIX})?"
    r"(?<!\d)(?P<parent>\d+)"
    r"(?:\s*[\.\):]|\s*)?"
    r"(?:\(\s*(?P<paren>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*\)"
    r"|\[\s*(?P<bracket>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*\]"
    r"|(?P<bare>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*[\.\):](?!\d))",
    re.IGNORECASE,
)
_BLOCK_SIMPLE_HEADER_RE = re.compile(
    rf"^\s*(?:\\[\[\(])?\s*(?:{_BLOCK_HEADER_PREFIX})?"
    r"(?<!\d)(?P<parent>\d+)(?!\d)\s*[\.\):](?!\d)",
    re.IGNORECASE,
)

# Prefixed headers only (Ans/Answer/Sol/Q) for splitting mid-block / raw bodies.
# Bare "2." is intentionally excluded so table rows like "2^1 = 2" never become Q2.
_INTERNAL_PREFIXED_SUBPART_RE = re.compile(
    rf"(?:^|\n)\s*(?:\\[\[\(])?\s*{_BLOCK_HEADER_PREFIX}"
    r"(?<!\d)(?P<parent>\d+)"
    r"(?:\s*[\.\):]|\s*)?"
    r"(?:\(\s*(?P<paren>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*\)"
    r"|\[\s*(?P<bracket>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*\]"
    r"|(?P<bare>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*[\.\):](?!\d))",
    re.IGNORECASE,
)
_INTERNAL_PREFIXED_SIMPLE_RE = re.compile(
    rf"(?:^|\n)\s*(?:\\[\[\(])?\s*{_BLOCK_HEADER_PREFIX}"
    r"(?<!\d)(?P<parent>\d+)(?!\d)\s*[\.\):](?!\d)",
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


def _parent_int(key: str) -> int | None:
    match = re.match(r"^(\d+)", key)
    if not match:
        return None
    try:
        return int(match.group(1))
    except ValueError:
        return None


def _strip_ans_misread_as_10_prefix(body: str, q_key: str) -> str:
    """Drop a leading ``10N`` that is OCR's misread of handwritten ``Ans N``.

    Vision often transcribes the margin label ``Ans 2`` as ``102``. The existing
    header stripper treats ``102`` as question 102 (out of published range) and
    leaves it in the slice. Only strip when ``q=N`` is already attributed and
    the remainder looks like a label separator, never when ``10N`` is the answer.
    """
    n = _parent_int(q_key)
    if n is None or not body:
        return body
    stripped = body.lstrip()
    token = f"10{n}"
    if not stripped.startswith(token):
        return body
    rest = stripped[len(token) :]
    if rest.startswith(")"):
        return body
    if not rest.strip():
        return body
    if rest[0].isspace() or rest[0] == ",":
        return rest.lstrip(" \t,")
    if re.match(r"^\d,", rest):
        return rest
    return body


def _extract_block_header(
    body: str,
    *,
    max_parent: int | None,
    require_prefix: bool = False,
) -> tuple[str | None, str]:
    """If body starts with an answer header, return (key, body_without_header).

    ``require_prefix=True`` (raw OCR gaps) only accepts Ans/Answer/Sol/Q-prefixed
    headers; bare ``4.`` starts stay content so mid-solution numerals and table
    rows never become headers outside the sequence-checked path.
    """
    if not body or not body.strip():
        return None, body

    match = _BLOCK_SUBPART_HEADER_RE.match(body)
    if match and require_prefix and not re.search(r"[A-Za-z]", match.group(0)):
        match = None
    if match:
        parent = match.group("parent")
        if max_parent is not None:
            try:
                if int(parent) > max_parent:
                    return None, body
            except ValueError:
                pass
        subpart = match.group("paren") or match.group("bracket") or match.group("bare") or ""
        key = (
            _canonical_subpart_key(parent, subpart)
            if subpart
            else normalize_question_number(parent)
        )
        return key, body[match.end() :]

    match = _BLOCK_SIMPLE_HEADER_RE.match(body)
    if match and require_prefix and not re.search(r"[A-Za-z]", match.group(0)):
        match = None
    if match:
        parent = match.group("parent")
        if max_parent is not None:
            try:
                if int(parent) > max_parent:
                    return None, body
            except ValueError:
                pass
        return normalize_question_number(parent), body[match.end() :]

    return None, body


def _accept_parent(parent: str, max_parent: int | None) -> bool:
    if max_parent is None:
        return True
    try:
        return int(parent) <= max_parent
    except ValueError:
        return True


def _find_prefixed_headers_in_body(
    body: str,
    *,
    max_parent: int | None,
) -> list[tuple[int, int, str]]:
    """Return (header_start, content_start, key) for Ans/Answer/Sol/Q headers in body."""
    if not body:
        return []
    headers: list[tuple[int, int, str]] = []
    subpart_spans: list[tuple[int, int]] = []
    for match in _INTERNAL_PREFIXED_SUBPART_RE.finditer(body):
        parent = match.group("parent")
        if not _accept_parent(parent, max_parent):
            continue
        subpart = match.group("paren") or match.group("bracket") or match.group("bare") or ""
        if not subpart:
            continue
        key = _canonical_subpart_key(parent, subpart)
        headers.append((match.start(), match.end(), key))
        subpart_spans.append((match.start(), match.end()))
    for match in _INTERNAL_PREFIXED_SIMPLE_RE.finditer(body):
        parent = match.group("parent")
        if not _accept_parent(parent, max_parent):
            continue
        span = (match.start(), match.end())
        if any(span[0] < end and span[1] > start for start, end in subpart_spans):
            continue
        headers.append((match.start(), match.end(), normalize_question_number(parent)))
    headers.sort(key=lambda item: item[0])
    return headers


def _split_body_on_answer_headers(
    body: str,
    *,
    max_parent: int | None,
) -> list[tuple[str | None, str]]:
    """Split a text/raw body on internal Ans/Answer/Sol/Q headers.

    Leading prose before the first header is attached to that header's content.
    Bodies with no prefixed header stay a single unlabeled segment.
    """
    headers = _find_prefixed_headers_in_body(body, max_parent=max_parent)
    if not headers:
        return [(None, body)]

    leading = body[: headers[0][0]].strip()
    segments: list[tuple[str | None, str]] = []
    for index, (_start, content_start, key) in enumerate(headers):
        end = headers[index + 1][0] if index + 1 < len(headers) else len(body)
        chunk = body[content_start:end].strip()
        if index == 0 and leading:
            chunk = f"{leading}\n{chunk}".strip() if chunk else leading
        segments.append((key, chunk))
    return segments


# A line holding ONLY "5." / "5)" / "5:" — the bare question-number-then-solution
# raw OCR shape. Only trusted when the number matches the expected sequence.
_BARE_SEQ_HEADER_LINE_RE = re.compile(
    r"^\s*(?:\\[\[\(])?\s*(?P<parent>\d{1,3})\s*[\.\):]\s*$"
)


def _next_published_parent(published_parents: list[int], after: int | None) -> int | None:
    """Smallest published parent strictly greater than ``after`` (None = start)."""
    floor = after if after is not None else 0
    for parent in published_parents:
        if parent > floor:
            return parent
    return None


def _split_on_sequential_bare_headers(
    body: str,
    *,
    start_parent: int | None,
    published_parents: list[int],
) -> list[tuple[str | None, str]]:
    """Split an unlabeled body on standalone bare-number header lines.

    A bare ``N.`` line is accepted as a header only when N is the next expected
    published parent after the last labeled one — so ``2^1 = 2`` table rows and
    mid-work numerals like ``4. 6x4 = 6`` (content after the number) never split.
    """
    expected = _next_published_parent(published_parents, start_parent)
    if expected is None:
        return [(None, body)]

    segments: list[tuple[str | None, list[str]]] = [(None, [])]
    for line in body.splitlines():
        match = _BARE_SEQ_HEADER_LINE_RE.match(line)
        if match and expected is not None and int(match.group("parent")) == expected:
            segments.append((str(expected), []))
            expected = _next_published_parent(published_parents, expected)
            continue
        segments[-1][1].append(line)

    result: list[tuple[str | None, str]] = []
    for key, lines in segments:
        chunk = "\n".join(lines).strip()
        if chunk or key is not None:
            result.append((key, chunk))
    return result


_STEM_STOPWORDS = frozenset(
    """the a an and or of to in on for with which what when where how can you your
    this that these those is are was were do does did not no any all each one two
    three four five six seven eight nine ten will would there their them then than
    into from have has had it its more most other some such only very also may
    might must shall should could been being if but as by at out up down over
    under about between number numbers question answer explain give write name
    find using use used draw drawn shown following figure fig visible""".split()
)


def _stem_tokens(text: str) -> set[str]:
    """Distinctive lowercase word tokens for stem-vs-content matching."""
    tokens: set[str] = set()
    for word in re.findall(r"[a-zA-Z]{3,}", text.lower()):
        if word in _STEM_STOPWORDS:
            continue
        tokens.add(word)
        if word.endswith("s") and len(word) > 3:
            tokens.add(word[:-1])
    return tokens


def _assign_units_by_stem_keywords(
    slices: dict[str, str],
    units: list[str],
    missing_keys: list[str],
    stem_by_key: dict[str, str],
) -> tuple[list[str], list[str]]:
    """Assign gap units to missing keys whose stem clearly matches their content.

    A unit is assigned only when one candidate stem scores at least 1 shared
    distinctive token and strictly beats every other candidate. Everything else
    falls through to positional gap-fill. Returns (leftover units, leftover keys).
    """
    if len(missing_keys) < 2 or not units:
        return units, missing_keys

    remaining_units = list(units)
    remaining_keys = list(missing_keys)
    for unit in list(remaining_units):
        unit_tokens = _stem_tokens(unit)
        if not unit_tokens:
            continue
        scores: list[tuple[int, str]] = []
        for key in remaining_keys:
            stem = stem_by_key.get(key) or ""
            scores.append((len(unit_tokens & _stem_tokens(stem)), key))
        scores.sort(reverse=True)
        best_score, best_key = scores[0]
        second_score = scores[1][0] if len(scores) > 1 else 0
        if best_score >= 1 and best_score > second_score:
            _append_slice(slices, best_key, unit)
            remaining_units.remove(unit)
            remaining_keys.remove(best_key)
            if len(remaining_keys) < 2:
                break
    return remaining_units, remaining_keys


def _render_block_content(kind: str, body: str) -> str:
    stripped = body.strip()
    if not stripped:
        return ""
    if kind == "diagram":
        return f"[DIAGRAM]\n{stripped}\n[/DIAGRAM]"
    return stripped


def _append_slice(slices: dict[str, str], key: str, chunk: str) -> None:
    chunk = chunk.strip()
    if not chunk:
        return
    existing = (slices.get(key) or "").strip()
    if existing:
        slices[key] = f"{existing}\n{chunk}"
    else:
        slices[key] = chunk


@dataclass
class _LabeledBlock:
    kind: str
    key: str | None
    content: str
    raw_key: str | None  # header key before credit folding


def _form_unlabeled_units(blocks: list[_LabeledBlock]) -> list[str]:
    """Group DIAGRAM+TEXT / TEXT+DIAGRAM pairs into units; else one block each."""
    units: list[str] = []
    index = 0
    while index < len(blocks):
        current = blocks[index]
        nxt = blocks[index + 1] if index + 1 < len(blocks) else None
        if (
            nxt is not None
            and current.kind == "diagram"
            and nxt.kind == "text"
            and nxt.key is None
        ):
            units.append(f"{current.content}\n{nxt.content}".strip())
            index += 2
            continue
        if (
            nxt is not None
            and current.kind == "text"
            and nxt.kind == "diagram"
            and current.key is None
        ):
            units.append(f"{current.content}\n{nxt.content}".strip())
            index += 2
            continue
        units.append(current.content)
        index += 1
    return [u for u in units if u.strip()]


def _ordered_question_keys(questions: list[ExtractedQuestion]) -> list[str]:
    keys: list[str] = []
    seen: set[str] = set()
    for question in questions:
        key = normalize_question_number(question.questionNumber)
        if key and key not in seen:
            seen.add(key)
            keys.append(key)
    return keys


def _missing_keys_in_gap(
    ordered_keys: list[str],
    *,
    after_parent: int | None,
    before_parent: int | None,
    already_sliced: set[str],
) -> list[str]:
    """Question keys whose parent number sits strictly between after and before."""
    missing: list[str] = []
    for key in ordered_keys:
        if key in already_sliced:
            continue
        parent = _parent_int(key)
        if parent is None:
            continue
        if after_parent is not None and parent <= after_parent:
            continue
        if before_parent is not None and parent >= before_parent:
            continue
        missing.append(key)
    return missing


def _assign_units_to_keys(
    slices: dict[str, str],
    units: list[str],
    keys: list[str],
) -> None:
    if not units or not keys:
        return
    if len(units) <= len(keys):
        for key, unit in zip(keys, units):
            _append_slice(slices, key, unit)
        return
    # Extra units concatenate onto the last missing key.
    for key, unit in zip(keys[:-1], units):
        _append_slice(slices, key, unit)
    remainder = "\n".join(units[len(keys) - 1 :])
    _append_slice(slices, keys[-1], remainder)


def _slice_tagged_answer_sheet(
    ocr_text: str,
    questions: list[ExtractedQuestion],
) -> dict[str, str]:
    question_keys = {normalize_question_number(q.questionNumber) for q in questions}
    ordered_keys = _ordered_question_keys(questions)
    max_parent = _max_parent_number(questions)
    published_parents = sorted(
        {p for p in (_parent_int(k) for k in ordered_keys) if p is not None}
    )
    stem_by_key = {
        normalize_question_number(q.questionNumber): (q.question or "")
        for q in questions
    }

    # Trust ladder rung 1: q= attribution written by the OCR vision model.
    # text + raw are both answer prose. raw gaps appear when OCR only tags some
    # blocks; dropping them hid Ans2–Ans8 headers in production dumps.
    source_blocks: list[tuple[str, str, str | None, bool]] = []
    for block in parse_answer_sheet_ocr_blocks(ocr_text):
        if not block.body.strip():
            continue
        kind = "diagram" if block.kind == "diagram" else "text"
        is_raw = block.kind == "raw"
        q_key = normalize_question_number(block.q) if block.q else None
        if q_key and q_key not in question_keys and _parent_int(q_key) is None:
            # Attribution the pipeline cannot map (e.g. q=roman) — ignore it.
            q_key = None
        source_blocks.append((kind, block.body, q_key or None, is_raw))

    # Rungs 2–3: expand unattributed text/raw bodies on internal prefixed
    # headers, then on sequence-consistent standalone bare-number lines.
    expanded: list[tuple[str, str, str | None, bool]] = []
    last_parent: int | None = None
    for kind, body, q_key, is_raw in source_blocks:
        if q_key is not None:
            # OCR attributed this block: strip a redundant AnsN header, no splits.
            header_key, body_after = _extract_block_header(body, max_parent=max_parent)
            if header_key is not None and _parent_int(header_key) == _parent_int(q_key):
                body = body_after
            if kind != "diagram":
                body = _strip_ans_misread_as_10_prefix(body, q_key)
            expanded.append((kind, body, q_key, is_raw))
            parent = _parent_int(q_key)
            last_parent = parent if parent is not None else last_parent
            continue
        if kind == "diagram":
            expanded.append((kind, body, None, is_raw))
            continue
        for pre_key, segment in _split_body_on_answer_headers(
            body, max_parent=max_parent
        ):
            if pre_key is not None:
                expanded.append((kind, segment, pre_key, is_raw))
                parent = _parent_int(pre_key)
                last_parent = parent if parent is not None else last_parent
                continue
            for bare_key, bare_segment in _split_on_sequential_bare_headers(
                segment,
                start_parent=last_parent,
                published_parents=published_parents,
            ):
                expanded.append((kind, bare_segment, bare_key, is_raw))
                if bare_key is not None:
                    parent = _parent_int(bare_key)
                    last_parent = parent if parent is not None else last_parent

    labeled: list[_LabeledBlock] = []
    for kind, body, pre_key, is_raw in expanded:
        if pre_key is not None:
            # Header already consumed by the splitter; body is content only.
            raw_key, body_after = pre_key, body
        else:
            # Raw gaps only honor prefixed block-start headers; bare numbers in
            # raw must pass the sequence-checked standalone-line rung instead.
            raw_key, body_after = _extract_block_header(
                body, max_parent=max_parent, require_prefix=is_raw
            )
        credit_key: str | None = None
        prefix = ""
        if raw_key is not None:
            credited = _credit_key_for_slice(raw_key, question_keys)
            if credited is None:
                # Header outside published range — treat as unlabeled content.
                raw_key = None
                body_after = body if pre_key is None else body
            else:
                credit_key, prefix = credited
        content = _render_block_content(
            kind, body_after if raw_key is not None else body
        )
        if prefix and content:
            content = f"{prefix}{content}"
        if not content.strip():
            # Header-only empty TEXT (e.g. Ans7.) still anchors the question.
            if credit_key is not None:
                labeled.append(
                    _LabeledBlock(
                        kind=kind,
                        key=credit_key,
                        content="",
                        raw_key=raw_key,
                    )
                )
            continue
        labeled.append(
            _LabeledBlock(
                kind=kind,
                key=credit_key,
                content=content,
                raw_key=raw_key,
            )
        )

    slices: dict[str, str] = {}
    # Pass 1: place explicitly labeled blocks.
    for item in labeled:
        if item.key is None:
            continue
        if item.content.strip():
            _append_slice(slices, item.key, item.content)
        elif item.key not in slices:
            # Record empty labeled anchor so gap math knows the question was seen.
            slices.setdefault(item.key, "")

    # Pass 2: gap-fill unlabeled runs between labeled anchors.
    runs: list[tuple[int | None, int | None, list[_LabeledBlock]]] = []
    current_unlabeled: list[_LabeledBlock] = []
    prev_label_parent: int | None = None

    def _flush(next_parent: int | None) -> None:
        nonlocal current_unlabeled, prev_label_parent
        if current_unlabeled:
            runs.append((prev_label_parent, next_parent, current_unlabeled))
            current_unlabeled = []

    for item in labeled:
        if item.key is not None:
            parent = _parent_int(item.key)
            _flush(parent)
            prev_label_parent = parent if parent is not None else prev_label_parent
        else:
            current_unlabeled.append(item)
    _flush(None)

    for after_parent, before_parent, unlabeled_blocks in runs:
        units = _form_unlabeled_units(unlabeled_blocks)
        if not units:
            continue
        # Keys already having non-empty content are "already sliced".
        already = {k for k, v in slices.items() if v.strip()}
        # Empty labeled anchors still count as claimed.
        already |= {k for k, v in slices.items() if not v.strip() and k}
        missing = _missing_keys_in_gap(
            ordered_keys,
            after_parent=after_parent,
            before_parent=before_parent,
            already_sliced=already,
        )
        if not missing:
            # No hole in the published set. Default: attach to the previous
            # labeled parent. But a diagram is often drawn ABOVE its question
            # header, so let a clear stem-keyword winner pick the next anchor.
            after_key = next(
                (k for k in ordered_keys if _parent_int(k) == after_parent), None
            )
            before_key = next(
                (k for k in ordered_keys if _parent_int(k) == before_parent), None
            )
            if after_key is None:
                continue
            for unit in units:
                target = after_key
                if before_key is not None:
                    unit_tokens = _stem_tokens(unit)
                    after_score = len(
                        unit_tokens & _stem_tokens(stem_by_key.get(after_key) or "")
                    )
                    before_score = len(
                        unit_tokens & _stem_tokens(stem_by_key.get(before_key) or "")
                    )
                    if before_score >= 1 and before_score > after_score:
                        target = before_key
                _append_slice(slices, target, unit)
            continue
        # Rung 4: stem-keyword match resolves multi-key gaps before rung 5's
        # positional zip, so a mis-ordered diagram lands on the right question.
        units_left, keys_left = _assign_units_by_stem_keywords(
            slices, units, missing, stem_by_key
        )
        _assign_units_to_keys(slices, units_left, keys_left)

    # Drop empty placeholder slices (header-only with no gap-filled content).
    slices = {k: v for k, v in slices.items() if v.strip()}

    labeled_count = sum(1 for item in labeled if item.key is not None)
    unlabeled_count = sum(1 for item in labeled if item.key is None)
    missing_keys = [k for k in ordered_keys if k not in slices]
    logger.info(
        "answer slicer tagged=true blocks=%s labeled=%s unlabeled=%s "
        "sliceKeys=%s missingKeys=%s",
        len(labeled),
        labeled_count,
        unlabeled_count,
        sorted(slices, key=_hint_sort_key),
        missing_keys,
    )
    if labeled_count == 0 and labeled:
        logger.warning(
            "answer slicer: tagged OCR but zero block-start headers recognized"
        )
    if ordered_keys and len(slices) < max(1, len(ordered_keys) // 2):
        logger.warning(
            "answer slicer: low coverage slices=%s questions=%s",
            len(slices),
            len(ordered_keys),
        )
    return slices


def _slice_legacy_answer_sheet(
    ocr_text: str,
    questions: list[ExtractedQuestion],
) -> dict[str, str]:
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


def slice_answer_sheet(
    ocr_text: str,
    questions: list[ExtractedQuestion],
) -> dict[str, str]:
    """Cut OCR text into per-question chunks.

    Tagged OCR (``[TEXT]`` / ``[DIAGRAM]``): block-first path — headers label
    blocks; unlabeled diagram/text units fill gaps between labeled answers.

    Untagged OCR: legacy flat header-to-header regex path.
    """
    if not ocr_text or not ocr_text.strip():
        return {}
    if has_answer_sheet_ocr_tags(ocr_text):
        return _slice_tagged_answer_sheet(ocr_text, questions)
    return _slice_legacy_answer_sheet(ocr_text, questions)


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


_TAG_ONLY_LINE_RE = re.compile(r"^\[/?\s*(?:TEXT|DIAGRAM)\s*\]$", re.IGNORECASE)


def _hint_preview_line(text: str, max_chars: int) -> str:
    """First meaningful line for anchors; skip lone [TEXT]/[DIAGRAM] tags."""
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if _TAG_ONLY_LINE_RE.match(stripped):
            continue
        return stripped[:max_chars]
    collapsed = " ".join(text.split())
    return collapsed[:max_chars] if collapsed else ""


def build_slice_hints(slices: dict[str, str], max_chars: int = 80) -> str:
    """Render slicer output as anchor hints for the LLM extract prompt."""
    if not slices:
        return "(none)"
    lines: list[str] = []
    for key in sorted(slices, key=_hint_sort_key):
        text = slices[key].strip()
        preview = _hint_preview_line(text, max_chars) if text else ""
        lines.append(f"- Q{key}: {preview}")
    return "\n".join(lines)
