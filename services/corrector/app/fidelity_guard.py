"""Fidelity guard: preserve consistent student mistakes; allow OCR glyph repairs.

After LLM extract, surgical edits that align student work with the question paper
(e.g. a-bx → a+bx) are reverted when OCR repeats the divergent form. Isolated
confusable glyphs (q vs a) that extract repaired are kept when OCR is inconsistent
or the repair matches question variables without contradicting repeated OCR.
"""

from __future__ import annotations

import logging
import re
from collections import Counter

from app.schemas import ExtractedQuestion, ExtractedStudentAnswer, WorkEdit
from app.utils import normalize_question_number

logger = logging.getLogger(__name__)

# Prefer a±bx (with trailing x) so "x - a-bx" yields a-bx, not x-a.
_SIGNED_ATOM_BX = re.compile(
    r"(?<![a-z])([a-z])\s*([+-])\s*([a-z])\s*[xX](?![a-z])",
    re.IGNORECASE,
)
# Plain a±b only when not followed by x.
_SIGNED_ATOM_PLAIN = re.compile(
    r"(?<![a-z])([a-z])\s*([+-])\s*([a-z])(?![a-zxX])",
    re.IGNORECASE,
)

# Visually confusable single-letter pairs (handwriting / OCR).
_CONFUSABLE_PAIRS: tuple[tuple[str, str], ...] = (
    ("q", "a"),
    ("a", "q"),
    ("l", "1"),
    ("1", "l"),
    ("o", "0"),
    ("0", "o"),
)

_FIDELITY_CONFIDENCE_PENALTY = 0.1
_MIN_CONSISTENT_COUNT = 2


def _normalize_compact(text: str) -> str:
    """Strip LaTeX noise for counting math atoms, keeping token boundaries."""
    text = text or ""
    text = re.sub(r"\\[a-zA-Z]+\*?", " ", text)
    text = re.sub(
        r"\b(log|ln|sin|cos|tan|sec|cot|csc|sqrt)\b",
        " ",
        text,
        flags=re.IGNORECASE,
    )
    for ch in "{}()[]\\":
        text = text.replace(ch, " ")
    text = re.sub(r"\s+", " ", text.lower()).strip()
    return text


def _atom_key(base: str, sign: str, second: str, has_x: bool) -> str:
    return f"{base.lower()}{sign}{second.lower()}{'x' if has_x else ''}"


def _atom_family(atom: str) -> str:
    """Family key ignoring sign: 'a±bx' → 'a_b_x'."""
    m = re.match(r"^([a-z])([+-])([a-z])(x)?$", atom)
    if not m:
        return atom
    return f"{m.group(1)}_{m.group(3)}_{m.group(4) or ''}"


def _flip_sign_atom(atom: str) -> str | None:
    m = re.match(r"^([a-z])([+-])([a-z])(x)?$", atom)
    if not m:
        return None
    flip = "-" if m.group(2) == "+" else "+"
    return f"{m.group(1)}{flip}{m.group(3)}{m.group(4) or ''}"


def _count_signed_atoms(text: str) -> Counter[str]:
    spaced = _normalize_compact(text)
    counts: Counter[str] = Counter()
    occupied: list[tuple[int, int]] = []

    def _overlaps(start: int, end: int) -> bool:
        return any(not (end <= s or start >= e) for s, e in occupied)

    for match in _SIGNED_ATOM_BX.finditer(spaced):
        key = _atom_key(match.group(1), match.group(2), match.group(3), True)
        counts[key] += 1
        occupied.append((match.start(), match.end()))

    for match in _SIGNED_ATOM_PLAIN.finditer(spaced):
        if _overlaps(match.start(), match.end()):
            continue
        key = _atom_key(match.group(1), match.group(2), match.group(3), False)
        counts[key] += 1

    if counts:
        return counts

    # Fallback without spaces (some OCR is delimiter-dense).
    compact = spaced.replace(" ", "")
    for match in _SIGNED_ATOM_BX.finditer(compact):
        key = _atom_key(match.group(1), match.group(2), match.group(3), True)
        counts[key] += 1
    return counts


def _count_var_letters(text: str) -> Counter[str]:
    spaced = _normalize_compact(text)
    counts: Counter[str] = Counter()
    for match in re.finditer(r"(?<![a-z])([a-z])(?![a-z])", spaced):
        counts[match.group(1)] += 1
    return counts


def _replace_signed_atom(text: str, from_atom: str, to_atom: str) -> str:
    """Replace flexible whitespace/LaTeX variants of a signed atom."""
    m_from = re.match(r"^([a-z])([+-])([a-z])(x)?$", from_atom)
    m_to = re.match(r"^([a-z])([+-])([a-z])(x)?$", to_atom)
    if not m_from or not m_to:
        return text
    base, sign, second, has_x = m_from.groups()
    t_base, t_sign, t_second, t_has_x = m_to.groups()
    if has_x:
        pattern = re.compile(
            rf"(?<![a-zA-Z]){re.escape(base)}\s*"
            rf"\{sign}\s*"
            rf"{re.escape(second)}\s*[xX](?![a-zA-Z])",
            re.IGNORECASE,
        )
        replacement = f"{t_base}{t_sign}{t_second}{'x' if t_has_x else ''}"
        return pattern.sub(replacement, text)
    pattern = re.compile(
        rf"(?<![a-zA-Z]){re.escape(base)}\s*"
        rf"\{sign}\s*"
        rf"{re.escape(second)}(?![a-zxX])",
        re.IGNORECASE,
    )
    replacement = f"{t_base}{t_sign}{t_second}"
    return pattern.sub(replacement, text)


def _replace_letter_token(text: str, from_letter: str, to_letter: str) -> str:
    """Replace standalone letter tokens (not part of longer words like cos)."""
    if len(from_letter) != 1 or len(to_letter) != 1:
        return text
    pattern = re.compile(
        rf"(?<![a-zA-Z]){re.escape(from_letter)}(?![a-zA-Z])",
        re.IGNORECASE,
    )

    def _sub(match: re.Match[str]) -> str:
        ch = match.group(0)
        if ch.isupper():
            return to_letter.upper()
        return to_letter.lower()

    return pattern.sub(_sub, text)


def _decide_signed_atom(
    ocr_counts: Counter[str],
    extract_counts: Counter[str],
    question_counts: Counter[str],
    extract_atom: str,
) -> tuple[str, str] | None:
    """Return (from_extract, to_ocr) if extract should be reverted, else None."""
    ocr_flip = _flip_sign_atom(extract_atom)
    if ocr_flip is None:
        return None
    family = _atom_family(extract_atom)
    # Prefer the OCR-dominant member of this sign family.
    family_ocr = {
        atom: count
        for atom, count in ocr_counts.items()
        if _atom_family(atom) == family
    }
    if not family_ocr:
        return None

    ocr_dominant, ocr_dom_count = max(family_ocr.items(), key=lambda kv: kv[1])
    extract_count = extract_counts.get(extract_atom, 0)
    question_has_extract = question_counts.get(extract_atom, 0) > 0
    question_has_ocr = question_counts.get(ocr_dominant, 0) > 0

    if extract_atom == ocr_dominant:
        return None  # already matches OCR

    # Consistent student mistake: OCR repeats the divergent form.
    if ocr_dom_count >= _MIN_CONSISTENT_COUNT and extract_count > 0:
        return extract_atom, ocr_dominant

    # Question-alignment bias: extract matches question, OCR does not.
    if (
        question_has_extract
        and not question_has_ocr
        and ocr_dom_count >= 1
        and extract_atom != ocr_dominant
    ):
        return extract_atom, ocr_dominant

    return None


def _confusable_preferred_letter(
    left: str,
    right: str,
    ocr_letters: Counter[str],
    question_letters: Counter[str],
) -> str | None:
    """Pick the handwriting-intent letter for a confusable pair, or None."""
    ocr_left = ocr_letters.get(left, 0)
    ocr_right = ocr_letters.get(right, 0)
    q_left = question_letters.get(left, 0) > 0
    q_right = question_letters.get(right, 0) > 0

    # Question names the intended parameter when OCR is mixed / rare misread.
    if q_left and not q_right:
        preferred, other = left, right
        ocr_pref, ocr_other = ocr_left, ocr_right
    elif q_right and not q_left:
        preferred, other = right, left
        ocr_pref, ocr_other = ocr_right, ocr_left
    else:
        return None

    # Mixed glyphs → teacher reads the question / dominant preferred letter.
    if ocr_other > 0 and ocr_pref > 0:
        return preferred
    # OCR only has preferred (extract may still have leftover other).
    if ocr_pref > 0 and ocr_other == 0:
        return preferred
    # OCR never successfully read the preferred glyph (e.g. a→9) but still has
    # the confusable other (q) — trust the question parameter name.
    if ocr_other > 0 and ocr_pref == 0:
        return preferred
    # Extract may still carry the misread even when OCR slice counts missed it
    # (narrow slice / formatting); caller requires `other` in extract work.
    return preferred


def _decide_confusable_pair(
    left: str,
    right: str,
    ocr_letters: Counter[str],
    extract_letters: Counter[str],
    question_letters: Counter[str],
) -> tuple[str, str, str] | None:
    """Return (from, to, action) for 'apply_repair', 'keep_repair', or 'revert'."""
    preferred = _confusable_preferred_letter(left, right, ocr_letters, question_letters)
    other = right if preferred == left else left if preferred == right else None

    if preferred and other:
        # Extract still has OCR misread glyph → repair toward preferred.
        # Only act when `other` appears in THIS work (avoids mega-slice false hits).
        if extract_letters.get(other, 0) > 0:
            return other, preferred, "apply_repair"
        return None

    # No preferred from question+OCR heuristic: if extract matches question but
    # OCR consistently used the other letter, revert question-alignment bias.
    for cand, partner in ((left, right), (right, left)):
        if (
            extract_letters.get(cand, 0) > 0
            and question_letters.get(cand, 0) > 0
            and question_letters.get(partner, 0) == 0
            and ocr_letters.get(partner, 0) >= _MIN_CONSISTENT_COUNT
            and ocr_letters.get(cand, 0) == 0
        ):
            return cand, partner, "revert"
    return None


def apply_fidelity_to_work(
    student_work: str,
    ocr_slice: str,
    question_text: str,
) -> tuple[str, list[WorkEdit], list[WorkEdit], bool]:
    """Apply fidelity decisions to one question's studentWork.

    Returns (new_work, fidelity_reverts, ocr_repairs, lowered_confidence).
    """
    if not (student_work or "").strip() or not (ocr_slice or "").strip():
        return student_work, [], [], False

    ocr_atoms = _count_signed_atoms(ocr_slice)
    extract_atoms = _count_signed_atoms(student_work)
    question_atoms = _count_signed_atoms(question_text)
    ocr_letters = _count_var_letters(ocr_slice)
    extract_letters = _count_var_letters(student_work)
    question_letters = _count_var_letters(question_text)

    work = student_work
    reverts: list[WorkEdit] = []
    repairs: list[WorkEdit] = []
    lower_confidence = False

    # Sign-atom families: revert extract when OCR consistently disagrees.
    seen_families: set[str] = set()
    for extract_atom, _count in list(extract_atoms.items()):
        family = _atom_family(extract_atom)
        if family in seen_families:
            continue
        seen_families.add(family)
        decision = _decide_signed_atom(
            ocr_atoms, extract_atoms, question_atoms, extract_atom
        )
        if decision is None:
            # Mixed OCR signs within the family → keep extract, note as repair if
            # extract matches question and differs from a rare OCR form.
            flip = _flip_sign_atom(extract_atom)
            if (
                flip
                and ocr_atoms.get(flip, 0) > 0
                and ocr_atoms.get(extract_atom, 0) > 0
                and question_atoms.get(extract_atom, 0) > 0
            ):
                repairs.append(
                    WorkEdit(
                        fromToken=flip,
                        toToken=extract_atom,
                        reason="inconsistent_glyph",
                        kept=True,
                    )
                )
            continue
        from_tok, to_tok = decision
        new_work = _replace_signed_atom(work, from_tok, to_tok)
        if new_work != work:
            work = new_work
            reverts.append(
                WorkEdit(
                    fromToken=from_tok,
                    toToken=to_tok,
                    reason="consistent_ocr_vs_question",
                )
            )

    # Confusable single letters (q/a, etc.) — unique unordered pairs.
    seen_pairs: set[tuple[str, str]] = set()
    for left, right in _CONFUSABLE_PAIRS:
        pair = tuple(sorted((left, right)))
        if pair in seen_pairs:
            continue
        seen_pairs.add(pair)
        # Refresh extract letter counts after prior edits.
        extract_letters = _count_var_letters(work)
        decision = _decide_confusable_pair(
            left, right, ocr_letters, extract_letters, question_letters
        )
        if decision is None:
            continue
        from_tok, to_tok, action = decision
        if action == "apply_repair":
            new_work = _replace_letter_token(work, from_tok, to_tok)
            if new_work != work:
                work = new_work
                repairs.append(
                    WorkEdit(
                        fromToken=from_tok,
                        toToken=to_tok,
                        reason="inconsistent_glyph",
                        kept=True,
                    )
                )
            continue
        # revert
        new_work = _replace_letter_token(work, from_tok, to_tok)
        if new_work != work:
            work = new_work
            reverts.append(
                WorkEdit(
                    fromToken=from_tok,
                    toToken=to_tok,
                    reason="consistent_ocr_vs_question",
                )
            )

    if not reverts and not repairs:
        # Detect question-aligned edits we couldn't surgically revert: lower confidence.
        for extract_atom, count in extract_atoms.items():
            flip = _flip_sign_atom(extract_atom)
            if not flip:
                continue
            if (
                count > 0
                and ocr_atoms.get(extract_atom, 0) == 0
                and ocr_atoms.get(flip, 0) > 0
                and question_atoms.get(extract_atom, 0) > 0
            ):
                lower_confidence = True
                break

    return work, reverts, repairs, lower_confidence or bool(reverts)


def apply_fidelity_guard(
    items: list[ExtractedStudentAnswer],
    slices: dict[str, str],
    cleaned_ocr: str,
    questions: list[ExtractedQuestion],
) -> tuple[list[ExtractedStudentAnswer], dict[str, int]]:
    """Run fidelity guard on merged extraction items.

    Returns (updated items, telemetry counts).
    """
    by_key = {
        normalize_question_number(q.questionNumber): q for q in questions
    }
    updated: list[ExtractedStudentAnswer] = []
    revert_count = 0
    repair_count = 0

    for item in items:
        key = normalize_question_number(item.questionNumber)
        question = by_key.get(key)
        question_text = (question.question if question else item.question) or ""
        slice_text = (slices.get(key) or "").strip() or cleaned_ocr
        work = item.studentWork or ""
        if not work.strip():
            updated.append(item)
            continue

        new_work, reverts, repairs, lower_conf = apply_fidelity_to_work(
            work, slice_text, question_text
        )
        updates: dict[str, object] = {}
        if reverts:
            updates["fidelityReverts"] = list(item.fidelityReverts) + reverts
            revert_count += len(reverts)
        if repairs:
            updates["ocrRepairs"] = list(item.ocrRepairs) + repairs
            repair_count += len(repairs)
        if new_work != work:
            updates["studentWork"] = new_work
        if lower_conf or reverts:
            updates["confidence"] = max(0.0, item.confidence - _FIDELITY_CONFIDENCE_PENALTY)
        if updates:
            logger.info(
                "fidelity guard q%s: reverts=%s repairs=%s",
                item.questionNumber,
                [f"{e.fromToken}->{e.toToken}" for e in reverts],
                [f"{e.fromToken}->{e.toToken}" for e in repairs],
            )
            updated.append(item.model_copy(update=updates))
        else:
            updated.append(item)

    telemetry = {
        "fidelityReverts": revert_count,
        "ocrRepairsKept": repair_count,
    }
    return updated, telemetry
