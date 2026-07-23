"""Fidelity guard: channel repairs only; never homogenize content mistakes.

Channel (lookalike) glyph repairs (q vs a, etc.) are allowed.
Oppositional content forms (+/− in a±bx, mid-solution transitions) are preserved
line-locally. Extract that "fixes" content toward the question paper is restored
from OCR per line — never by majority vote across the whole block.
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

# Visually confusable single-letter pairs (handwriting / OCR) — CHANNEL only.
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

    compact = spaced.replace(" ", "")
    for match in _SIGNED_ATOM_BX.finditer(compact):
        key = _atom_key(match.group(1), match.group(2), match.group(3), True)
        counts[key] += 1
    return counts


def _family_forms(counts: Counter[str], family: str) -> set[str]:
    return {atom for atom in counts if _atom_family(atom) == family}


def family_has_mixed_oppositional_signs(text: str) -> bool:
    """True when any sign family appears with both + and − forms (content transition)."""
    counts = _count_signed_atoms(text)
    families: dict[str, set[str]] = {}
    for atom in counts:
        families.setdefault(_atom_family(atom), set()).add(atom)
    for forms in families.values():
        if len(forms) >= 2:
            return True
    return False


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


def _blank_family_atoms(text: str, family: str) -> str:
    """Replace signed atoms of a family with a neutral placeholder for matching."""
    spaced = _normalize_compact(text)
    for atom in list(_count_signed_atoms(spaced)):
        if _atom_family(atom) != family:
            continue
        m = re.match(r"^([a-z])([+-])([a-z])(x)?$", atom)
        if not m:
            continue
        base, _sign, second, has_x = m.groups()
        if has_x:
            pattern = re.compile(
                rf"(?<![a-zA-Z]){re.escape(base)}\s*[+-]\s*{re.escape(second)}\s*[xX](?![a-zA-Z])",
                re.IGNORECASE,
            )
            spaced = pattern.sub("ATOM", spaced)
        else:
            pattern = re.compile(
                rf"(?<![a-zA-Z]){re.escape(base)}\s*[+-]\s*{re.escape(second)}(?![a-zxX])",
                re.IGNORECASE,
            )
            spaced = pattern.sub("ATOM", spaced)
    return re.sub(r"\s+", " ", spaced).strip()


def _line_fingerprint(text: str, family: str) -> str:
    """Normalize a line with family signed atoms blanked for matching."""
    return _blank_family_atoms(text, family)


def _best_ocr_line(
    extract_line: str,
    ocr_lines: list[str],
    family: str,
    *,
    require_forms: set[str] | None = None,
) -> tuple[str, int]:
    """Pick the OCR line that best matches extract_line aside from the sign family.

    Returns (line, score). Score is token overlap; 0 means no usable match.
    """
    if not ocr_lines:
        return "", 0
    target = _line_fingerprint(extract_line, family)
    if not target:
        return "", 0
    best = ""
    best_score = 0
    target_tokens = set(target.split())
    for oline in ocr_lines:
        o_atoms = _family_forms(_count_signed_atoms(oline), family)
        if not o_atoms:
            continue
        if require_forms is not None and not (o_atoms & require_forms):
            continue
        fp = _line_fingerprint(oline, family)
        o_tokens = set(fp.split())
        score = len(target_tokens & o_tokens)
        if score > best_score:
            best_score = score
            best = oline
    return best, best_score


def _restore_content_signs_linewise(
    extract: str,
    ocr: str,
    question: str,
) -> tuple[str, list[WorkEdit]]:
    """Restore oppositional signed atoms from OCR line-locally; never majority-homogenize.

    - Mixed OCR forms: restore each extract line toward its best-matched OCR form,
      but never erase a form that OCR still has on a better/equal same-form match.
    - Uniform OCR form with extract flipped to question: restore toward OCR.
    """
    ocr_counts = _count_signed_atoms(ocr)
    extract_counts = _count_signed_atoms(extract)
    question_counts = _count_signed_atoms(question)
    if not extract_counts:
        return extract, []

    families = {_atom_family(atom) for atom in extract_counts}
    ocr_lines = ocr.splitlines()
    extract_lines = extract.splitlines()
    reverts: list[WorkEdit] = []
    new_lines = list(extract_lines)

    for family in families:
        ocr_forms = _family_forms(ocr_counts, family)
        if not ocr_forms:
            continue
        question_forms = _family_forms(question_counts, family)
        mixed_ocr = len(ocr_forms) >= 2

        for idx, eline in enumerate(new_lines):
            e_forms = _family_forms(_count_signed_atoms(eline), family)
            if not e_forms:
                continue

            if mixed_ocr:
                overall_line, overall_score = _best_ocr_line(eline, ocr_lines, family)
                o_forms = (
                    _family_forms(_count_signed_atoms(overall_line), family)
                    if overall_line
                    else set()
                )
                if len(o_forms) != 1 or overall_score <= 0:
                    continue
                o_atom = next(iter(o_forms))
                for e_atom in list(e_forms):
                    if e_atom == o_atom or _flip_sign_atom(e_atom) != o_atom:
                        continue
                    # If OCR also has e_atom, only flip when opposite line matches better.
                    if e_atom in ocr_forms:
                        _same_line, same_score = _best_ocr_line(
                            eline, ocr_lines, family, require_forms={e_atom}
                        )
                        if same_score >= overall_score:
                            continue
                        # Merged extract lines (correct clause + later wrong clause glued
                        # together) often match both OCR forms competitively — leave
                        # them alone rather than wiping the OCR-supported early form.
                        _flip_line, flip_score = _best_ocr_line(
                            eline, ocr_lines, family, require_forms={o_atom}
                        )
                        e_count = _count_signed_atoms(eline).get(e_atom, 0)
                        if (
                            e_count >= 2
                            and same_score > 0
                            and flip_score > 0
                            and abs(same_score - flip_score) <= 1
                        ):
                            continue
                    replaced = _replace_signed_atom(new_lines[idx], e_atom, o_atom)
                    if replaced != new_lines[idx]:
                        new_lines[idx] = replaced
                        reverts.append(
                            WorkEdit(
                                fromToken=e_atom,
                                toToken=o_atom,
                                reason="line_local_ocr_content",
                            )
                        )
                continue

            o_atom = next(iter(ocr_forms))
            matched_line, score = _best_ocr_line(eline, ocr_lines, family)
            target = o_atom
            if matched_line and score > 0:
                matched_forms = _family_forms(_count_signed_atoms(matched_line), family)
                if len(matched_forms) == 1:
                    target = next(iter(matched_forms))
            for e_atom in list(e_forms):
                if e_atom == target or _flip_sign_atom(e_atom) != target:
                    continue
                if e_atom in question_forms or target == o_atom:
                    replaced = _replace_signed_atom(new_lines[idx], e_atom, target)
                    if replaced != new_lines[idx]:
                        new_lines[idx] = replaced
                        reverts.append(
                            WorkEdit(
                                fromToken=e_atom,
                                toToken=target,
                                reason="line_local_ocr_content",
                            )
                        )

        extract_counts = _count_signed_atoms("\n".join(new_lines))

    seen: set[tuple[str, str]] = set()
    unique: list[WorkEdit] = []
    for edit in reverts:
        key = (edit.fromToken, edit.toToken)
        if key in seen:
            continue
        seen.add(key)
        unique.append(edit)

    return "\n".join(new_lines), unique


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

    if q_left and not q_right:
        preferred, other = left, right
        ocr_pref, ocr_other = ocr_left, ocr_right
    elif q_right and not q_left:
        preferred, other = right, left
        ocr_pref, ocr_other = ocr_right, ocr_left
    else:
        return None

    if ocr_other > 0 and ocr_pref > 0:
        return preferred
    if ocr_pref > 0 and ocr_other == 0:
        return preferred
    if ocr_other > 0 and ocr_pref == 0:
        return preferred
    return preferred


def _decide_confusable_pair(
    left: str,
    right: str,
    ocr_letters: Counter[str],
    extract_letters: Counter[str],
    question_letters: Counter[str],
) -> tuple[str, str, str] | None:
    """Return (from, to, action) for 'apply_repair' or 'revert'."""
    preferred = _confusable_preferred_letter(left, right, ocr_letters, question_letters)
    other = right if preferred == left else left if preferred == right else None

    if preferred and other:
        if extract_letters.get(other, 0) > 0:
            return other, preferred, "apply_repair"
        return None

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

    # Content protection: line-local restore from OCR (no majority homogenize).
    restored, content_reverts = _restore_content_signs_linewise(
        work, ocr_slice, question_text
    )
    if restored != work:
        work = restored
        reverts.extend(content_reverts)

    # Channel repairs: confusable single letters (q/a, etc.).
    seen_pairs: set[tuple[str, str]] = set()
    for left, right in _CONFUSABLE_PAIRS:
        pair = tuple(sorted((left, right)))
        if pair in seen_pairs:
            continue
        seen_pairs.add(pair)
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
        # Extract question-aligned content we could not restore surgically.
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
