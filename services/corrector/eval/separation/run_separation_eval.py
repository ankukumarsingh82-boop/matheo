"""Answer-separation eval: old architecture vs new, on golden fixtures.

Runs both segmentation paths offline against golden per-question segments:

- OLD (frozen baseline, copied verbatim from the pre-overhaul code): regex
  slicer with longer-chunk-wins duplicates, full-coverage fast path that skips
  the LLM at fixed confidence 0.78, and longer-text-wins merge.
- NEW (current app code): hardened slicer, always-LLM with slice anchors,
  coverage guard with one targeted retry, grounding guard, grounding-scored
  merge with normalized slice fallbacks.

The LLM step is simulated with canned per-fixture responses (llm_items /
llm_retry_items in fixtures.json) so the comparison is deterministic and
runnable in CI. It therefore measures the *architecture* (slicing, path
selection, validation, merging), not live model quality.

Run:  python eval/separation/run_separation_eval.py   (from services/corrector)
"""

from __future__ import annotations

import asyncio
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.answer_slicer import build_slice_hints, slice_answer_sheet  # noqa: E402
from app.extraction_validator import apply_grounding_and_merge, ensure_coverage  # noqa: E402
from app.fidelity_guard import apply_fidelity_guard  # noqa: E402
from app.question_answer_mapper import map_questions_to_answers  # noqa: E402
from app.schemas import (  # noqa: E402
    ExtractedQuestion,
    ExtractedStudentAnswer,
    MatchedQuestionAnswer,
    QuestionMarks,
    QuestionOnlySetup,
)
from app.utils import (  # noqa: E402
    format_question_text,
    normalize_extraction,
    normalize_question_number,
)

FIXTURES_PATH = Path(__file__).with_name("fixtures.json")

# Confidence at/above which Nest treats an extraction as trustworthy
# (below it, needsReview is set). Used for the false-attempt metric.
REVIEW_THRESHOLD = 0.65


# --------------------------------------------------------------------------
# OLD path — frozen copy of the pre-overhaul answer_slicer.py. Do not "fix".
# --------------------------------------------------------------------------

_LEGACY_SUBPART_HEADER_RE = re.compile(
    r"(?:^|\n)\s*(?:Q(?:uestion)?\s*)?"
    r"(?<!\d)(\d+)"
    r"(?:\s*[\.\):]|\s*)?"
    r"(\(?\s*(i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*\)?|\[\s*(i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])\s*\])",
    re.IGNORECASE,
)
_LEGACY_SIMPLE_HEADER_RE = re.compile(
    r"(?:^|\n)\s*(?:Q(?:uestion)?\s*)?(?<!\d)(\d+)(?!\d)\s*[\.\):]",
    re.IGNORECASE,
)


def _legacy_canonical_subpart_key(parent: str, subpart: str) -> str:
    label = subpart.lower().strip("()[] ")
    return normalize_question_number(f"{parent}{label}")


def _legacy_find_question_headers(ocr_text: str) -> list[tuple[int, str, str]]:
    headers: list[tuple[int, str, str]] = []
    seen: set[str] = set()
    for match in _LEGACY_SUBPART_HEADER_RE.finditer(ocr_text):
        parent = match.group(1)
        subpart = match.group(2) or match.group(3) or ""
        key = (
            _legacy_canonical_subpart_key(parent, subpart)
            if subpart
            else normalize_question_number(parent)
        )
        if key in seen:
            continue
        seen.add(key)
        headers.append((match.start(), parent, key))
    for match in _LEGACY_SIMPLE_HEADER_RE.finditer(ocr_text):
        parent = match.group(1)
        key = normalize_question_number(parent)
        if key in seen:
            continue
        seen.add(key)
        headers.append((match.start(), parent, key))
    headers.sort(key=lambda item: item[0])
    return headers


def legacy_slice_answer_sheet(
    ocr_text: str,
    questions: list[ExtractedQuestion],
) -> dict[str, str]:
    if not ocr_text or not ocr_text.strip():
        return {}
    headers = _legacy_find_question_headers(ocr_text)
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


def legacy_answers_from_slices_when_ready(
    slices: dict[str, str],
    questions: list[ExtractedQuestion],
) -> list[ExtractedStudentAnswer] | None:
    if not questions:
        return None
    keys = [normalize_question_number(q.questionNumber) for q in questions]
    covered = sum(1 for key in keys if slices.get(key, "").strip())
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


def _legacy_pick_work_source(llm_work: str, slice_work: str) -> str:
    if not slice_work:
        return llm_work
    if not llm_work:
        return slice_work
    return slice_work if len(slice_work) >= len(llm_work) else llm_work


def legacy_merge_sliced_answers(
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
        chosen = _legacy_pick_work_source(llm_work, slice_work)
        updates: dict = {
            "llmStudentWork": llm_work or existing.llmStudentWork,
            "studentWork": chosen,
            "hasStudentWork": bool(chosen),
        }
        if chosen == slice_work and existing.confidence < 0.75:
            updates["confidence"] = 0.75
        by_key[key] = existing.model_copy(update=updates)

    return list(by_key.values())


# Frozen copy of the pre-overhaul mapper: exact number/label match with
# slice fallback only (no variant / offset / content / parent rungs).
def legacy_map_questions_to_answers(
    setup: QuestionOnlySetup,
    answers: list[ExtractedStudentAnswer],
    ocr_slices: dict[str, str] | None = None,
) -> list[MatchedQuestionAnswer]:
    slices = ocr_slices or {}
    matched: list[MatchedQuestionAnswer] = []

    def _find_by(attr: str, target_raw: str) -> ExtractedStudentAnswer | None:
        target = normalize_question_number(target_raw)
        for answer in answers:
            if normalize_question_number(getattr(answer, attr)) == target:
                return answer
        return None

    def _marks(question_number: str) -> float:
        target = normalize_question_number(question_number)
        for mark in setup.marks:
            if normalize_question_number(mark.questionNumber) == target:
                return mark.maxMarks
        return 0.0

    for index, question in enumerate(setup.questions):
        answer = _find_by("questionNumber", question.questionNumber) or _find_by(
            "questionLabel", question.questionLabel
        )
        key = normalize_question_number(question.questionNumber)
        slice_text = slices.get(key)
        common = {
            "index": index,
            "questionNumber": question.questionNumber,
            "questionLabel": question.questionLabel,
            "question": format_question_text(question.passage, question.question),
            "passage": question.passage,
            "maxMarks": _marks(question.questionNumber),
            "ocrSliceText": slice_text,
        }
        if answer is not None:
            has_work = bool(
                (answer.studentWork and answer.studentWork.strip())
                or (answer.studentAnswer and answer.studentAnswer.strip())
            )
            matched.append(
                MatchedQuestionAnswer(
                    **common,
                    studentWork=answer.studentWork,
                    studentAnswer=answer.studentAnswer,
                    hasStudentWork=answer.hasStudentWork or has_work,
                    extractionConfidence=answer.confidence,
                    noAttempt=not has_work,
                )
            )
        elif slice_text and slice_text.strip():
            matched.append(
                MatchedQuestionAnswer(
                    **common,
                    studentWork=slice_text.strip(),
                    hasStudentWork=True,
                    extractionConfidence=0.6,
                    noAttempt=False,
                )
            )
        else:
            matched.append(MatchedQuestionAnswer(**common, noAttempt=True))
    return matched


# --------------------------------------------------------------------------
# Fixture loading and path runners
# --------------------------------------------------------------------------


def load_fixtures() -> list[dict]:
    return json.loads(FIXTURES_PATH.read_text(encoding="utf-8"))


def _questions(fixture: dict) -> list[ExtractedQuestion]:
    return [
        ExtractedQuestion(confidence=1.0, **question)
        for question in fixture["questions"]
    ]


def _canned_llm_items(raw_items: list[dict]) -> list[ExtractedStudentAnswer]:
    """Mirror extract_answers post-processing on canned LLM output."""
    items = []
    for raw in raw_items:
        item = ExtractedStudentAnswer.model_validate(raw)
        original_work = item.studentWork
        item = normalize_extraction(item)
        if original_work and not item.llmStudentWork:
            item = item.model_copy(update={"llmStudentWork": original_work})
        items.append(item)
    return items


def _setup(fixture: dict) -> QuestionOnlySetup:
    return QuestionOnlySetup(
        questions=_questions(fixture),
        marks=[
            QuestionMarks(questionNumber=question["questionNumber"], maxMarks=1)
            for question in fixture["questions"]
        ],
    )


def run_old_path(
    fixture: dict,
) -> tuple[list[ExtractedStudentAnswer], list[MatchedQuestionAnswer]]:
    questions = _questions(fixture)
    ocr = fixture["ocr"]
    slices = legacy_slice_answer_sheet(ocr, questions)
    fast_items = legacy_answers_from_slices_when_ready(slices, questions)
    if fast_items is not None:
        items = legacy_merge_sliced_answers(fast_items, slices)
    else:
        llm_items = _canned_llm_items(fixture["llm_items"])
        items = legacy_merge_sliced_answers(llm_items, slices)
    mapped = legacy_map_questions_to_answers(_setup(fixture), items, slices)
    return items, mapped


def run_new_path(
    fixture: dict,
) -> tuple[list[ExtractedStudentAnswer], list[MatchedQuestionAnswer]]:
    questions = _questions(fixture)
    ocr = fixture["ocr"]
    slices = slice_answer_sheet(ocr, questions)
    build_slice_hints(slices)  # exercised for parity; canned LLM ignores hints
    llm_items = _canned_llm_items(fixture["llm_items"])

    retry_items = _canned_llm_items(fixture.get("llm_retry_items", []))

    async def canned_retry(_ocr: str, _missing: list[ExtractedQuestion]):
        return retry_items

    items, _retried = asyncio.run(
        ensure_coverage(llm_items, ocr, questions, retry_fn=canned_retry)
    )
    merged, _failures = apply_grounding_and_merge(items, slices, ocr, questions)
    merged, _fidelity = apply_fidelity_guard(merged, slices, ocr, questions)
    mapped = map_questions_to_answers(_setup(fixture), merged, slices)
    return merged, mapped


# --------------------------------------------------------------------------
# Metrics
# --------------------------------------------------------------------------


def _norm(text: str | None) -> str:
    """Alphanumeric-only comparison form, robust to LaTeX repair.

    normalize_extraction rewrites math ("sin x" -> "\\sin x", "sqrt(u)" ->
    "\\sqrt{u}"), so golden tokens are matched on letters and digits only.
    """
    return re.sub(r"[^a-z0-9]+", "", (text or "").lower())


def score_fixture(
    fixture: dict,
    mapped: list[MatchedQuestionAnswer],
) -> dict[str, float]:
    """Score the mapper output — the exact per-question input the marker sees."""
    golden: dict[str, dict] = fixture["golden"]
    mapped_by_key = {
        normalize_question_number(item.questionNumber): item for item in mapped
    }

    coverage_hits = 0.0
    recall_scores: list[float] = []
    precision_scores: list[float] = []
    answer_hits: list[float] = []
    mapping_hits: list[float] = []

    for key, expected in golden.items():
        item = mapped_by_key.get(normalize_question_number(key))
        work = _norm(item.studentWork if item else None)
        answer = _norm(item.studentAnswer if item else None)
        combined = f"{work} {answer}".strip()

        if expected["attempted"]:
            attempted = bool(item and (item.hasStudentWork or answer))
            coverage_hits += 1.0 if attempted else 0.0
        else:
            confident_false_attempt = bool(
                item
                and item.hasStudentWork
                and (item.extractionConfidence or 0.0) >= REVIEW_THRESHOLD
            )
            coverage_hits += 0.0 if confident_false_attempt else 1.0

        if expected["must_contain"]:
            hits = sum(1 for token in expected["must_contain"] if _norm(token) in combined)
            recall_scores.append(hits / len(expected["must_contain"]))
        if expected["must_not_contain"]:
            misses = sum(
                1 for token in expected["must_not_contain"] if _norm(token) not in combined
            )
            precision_scores.append(misses / len(expected["must_not_contain"]))
        if expected["answer"] is not None:
            answer_hits.append(1.0 if answer == _norm(expected["answer"]) else 0.0)

        # Mapping accuracy: strict per-question binary — did this question end
        # up with exactly its own (complete) work, or correctly blank?
        if expected["attempted"]:
            has_content = bool(item and (item.hasStudentWork or answer))
            tokens_ok = all(
                _norm(token) in combined for token in expected["must_contain"]
            )
            mapping_hits.append(1.0 if has_content and tokens_ok else 0.0)
        else:
            confident_false = bool(
                item
                and item.hasStudentWork
                and (item.extractionConfidence or 0.0) >= REVIEW_THRESHOLD
            )
            mapping_hits.append(0.0 if confident_false else 1.0)

    metrics: dict[str, float] = {"coverage_acc": coverage_hits / len(golden)}
    if recall_scores:
        metrics["work_recall"] = sum(recall_scores) / len(recall_scores)
    if precision_scores:
        metrics["work_precision"] = sum(precision_scores) / len(precision_scores)
    if answer_hits:
        metrics["answer_acc"] = sum(answer_hits) / len(answer_hits)
    metrics["mapping_acc"] = sum(mapping_hits) / len(mapping_hits)
    metrics["composite"] = sum(
        value for name, value in metrics.items() if name != "composite"
    ) / len(metrics)
    return metrics


def evaluate_all() -> dict[str, dict[str, dict[str, float]]]:
    """Return {fixture_name: {"old": metrics, "new": metrics}}."""
    results: dict[str, dict[str, dict[str, float]]] = {}
    for fixture in load_fixtures():
        _old_items, old_mapped = run_old_path(fixture)
        _new_items, new_mapped = run_new_path(fixture)
        results[fixture["name"]] = {
            "old": score_fixture(fixture, old_mapped),
            "new": score_fixture(fixture, new_mapped),
        }
    return results


def aggregate(results: dict[str, dict[str, dict[str, float]]], path: str) -> float:
    composites = [scores[path]["composite"] for scores in results.values()]
    return sum(composites) / len(composites)


def main() -> None:
    results = evaluate_all()
    header = f"{'fixture':<22} {'old composite':>14} {'new composite':>14}  detail (new)"
    print(header)
    print("-" * len(header))
    for name, scores in results.items():
        detail = ", ".join(
            f"{metric}={value:.2f}"
            for metric, value in scores["new"].items()
            if metric != "composite"
        )
        print(
            f"{name:<22} {scores['old']['composite']:>14.3f} "
            f"{scores['new']['composite']:>14.3f}  {detail}"
        )
    print("-" * len(header))
    print(
        f"{'AGGREGATE':<22} {aggregate(results, 'old'):>14.3f} "
        f"{aggregate(results, 'new'):>14.3f}"
    )


if __name__ == "__main__":
    main()
