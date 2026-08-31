"""Pre-solve assignment questions once so marking can reference a model solution.

Runs at publish time (one LLM call per question per assignment, amortized over
all students). The student report shows a continuous textbook-style write-up.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re

from app.llm import solver_deployment, structured
from app.prompt_pack import prompts_for
from app.schemas import (
    ModelSolution,
    QuestionOnlySetup,
    QuestionSolution,
    SolutionStep,
    SolverOutput,
)
from app.trace import trace_label
from app.utils import (
    _LINE_LETTER_SUBPART_RE,
    _LINE_ROMAN_SUBPART_RE,
    format_prompt_template,
    format_question_text,
    normalize_question_number,
)

logger = logging.getLogger(__name__)

SOLVER_CONCURRENCY = max(1, int(os.getenv("SOLVER_CONCURRENCY", "5")))
DEFAULT_CLASS_AUDIENCE = "Class 9-10 students (age 13-15)"

_RETRY_ADDENDUM = """

IMPORTANT: Your previous reply had no usable solution text.
You MUST return a non-empty "solution" string with the full working in continuous prose.
Do not return an answer-only response. Do not number steps.
"""

_INTERNAL_CHOICE_ADDENDUM = """

Internal choice ("OR"): this question offers TWO alternatives, ({label_a}) and ({label_b}).
Solve BOTH alternatives fully in this single continuous solution:
- Write a short labeled paragraph for ({label_a}) and another for ({label_b}). Do not number steps.
- In finalAnswer, give both answers labeled "({label_a}) ..." and "({label_b}) ...".
Students answer either alternative, so the marker needs a reference for each.
"""

_REQUIRED_SUBPART_ADDENDUM = """

Required sub-parts: this question has compulsory parts {labels} that the student must ALL answer.
- finalAnswer MUST include every listed label, e.g. "(a) ...; (b) ...; (c) ...".
- Do not collapse the item into a related stock problem (permutations / "how many numbers").
- Do not return a single unlabeled number when several parts were asked.
"""

_PROOF_ADDENDUM = """

This is a proof / "show that" / "verify" question.
- Write the complete class-valid proof in "solution" as continuous prose.
- finalAnswer is the CLAIM or required result (the identity, similarity, ratio, ...).
- Never put "Hence proved", "QED", or "proved" in finalAnswer.
"""

_SUBPART_RETRY_ADDENDUM = """

IMPORTANT: Your previous finalAnswer omitted the required sub-part labels {labels}.
Return finalAnswer with every label present, e.g. "(a) ...; (b) ...".
Solve THIS stem — do not substitute a related counting/permutation problem.
"""

_MCQ_ALLOWED_ADDENDUM = """

This is an MCQ. finalAnswer MUST be exactly one of these printed options:
{options}
- Pick the best listed option (letter and/or option text).
- Never invent a value that is not listed.
"""

_MCQ_RETRY_ADDENDUM = """

IMPORTANT: Your previous finalAnswer was not among the printed options.
finalAnswer MUST be one of:
{options}
Do not invent a value that is not listed.
"""

# Inline (a)/(b) task labels. Requires an opening paren so algebra like
# (a+b)^2 is not treated as sub-parts. Four or more (A)–(E) labels is an MCQ
# option list — not 3+, so a compulsory (A)(B)(C) task list is not skipped.
_INLINE_LETTER_TASK_RE = re.compile(r"\(\s*([a-d])\s*\)")
_CAPITAL_TASK_RE = re.compile(r"\(\s*([A-D])\s*\)")
_MCQ_OPTION_RE = re.compile(r"\(\s*([A-Ea-e])\s*\)")
_LEADING_OPTION_LETTER_RE = re.compile(
    r"^\s*(?:option\s+)?([A-Ea-e])(?=\s*[).:]|\s*$)",
    re.IGNORECASE,
)
_LATEX_DELIM_RE = re.compile(r"\\[\(\)\[\]]")
_PROOF_RE = re.compile(
    r"\b(prove(?:\s+that)?|show\s+that|verify(?:\s+that)?|hence\s+prove)\b",
    re.IGNORECASE,
)


def render_class_audience(class_level: int | None) -> str:
    """Audience line for SOLVER_PROMPT from classroom gradeLevel."""
    if class_level is None:
        return DEFAULT_CLASS_AUDIENCE
    return f"Class {int(class_level)} (NCERT) students"


def is_proof_question(text: str) -> bool:
    """True when the stem asks to prove / show that / verify rather than a numeric result."""
    return bool(text and _PROOF_RE.search(text))


def _is_four_option_mcq(text: str) -> bool:
    """Four or more (A)–(E) labels is an MCQ option list, not required sub-parts."""
    labels = {match.group(1).upper() for match in _MCQ_OPTION_RE.finditer(text or "")}
    return len(labels) >= 4


def parse_mcq_choices(text: str) -> list[tuple[str, str]]:
    """Printed (A)–(D) choice label+text when the stem is a 4-option MCQ.

    Handles Nest line-based `(A) 20` and qquad-separated OCR. Returns [] when
    there are not four distinct labelled choices with non-empty text.
    """
    if not text or not _is_four_option_mcq(text):
        return []

    matches = list(_MCQ_OPTION_RE.finditer(text))
    choices: list[tuple[str, str]] = []
    seen: set[str] = set()
    for index, match in enumerate(matches):
        label = match.group(1).upper()
        if label not in "ABCDE" or label in seen:
            continue
        start = match.end()
        end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
        raw = text[start:end]
        body = re.sub(r"\\qquad", " ", raw)
        body = " ".join(body.split()).strip(" \t:;,-")
        if not body:
            continue
        seen.add(label)
        choices.append((label, body))
    return choices if len(choices) >= 4 else []


def _normalize_choice_text(value: str) -> str:
    text = _LATEX_DELIM_RE.sub("", value or "")
    return re.sub(r"[\s,]", "", text).lower()


def _numeric_core(value: str) -> str | None:
    digits = re.sub(r"[^\d.]", "", (value or "").replace(",", ""))
    if not digits or digits == ".":
        return None
    return digits.rstrip(".")


def _letters_in_answer(final_answer: str) -> set[str]:
    letters = {match.group(1).upper() for match in _MCQ_OPTION_RE.finditer(final_answer)}
    leading = _LEADING_OPTION_LETTER_RE.match(final_answer)
    if leading:
        letters.add(leading.group(1).upper())
    return letters


def _option_text_from_answer(final_answer: str) -> str:
    stripped = _MCQ_OPTION_RE.sub(" ", final_answer)
    stripped = _LEADING_OPTION_LETTER_RE.sub(" ", stripped)
    return " ".join(stripped.split()).strip()


def final_answer_matches_choice(
    final_answer: str | None,
    choices: list[tuple[str, str]],
) -> bool:
    """True when finalAnswer is a printed MCQ option (letter and/or option text)."""
    if not choices:
        return True
    blob = (final_answer or "").strip()
    if not blob:
        return False
    choice_labels = {label for label, _ in choices}
    if _letters_in_answer(blob) & choice_labels:
        return True
    option_text = _option_text_from_answer(blob)
    norm_answer = _normalize_choice_text(option_text or blob)
    answer_num = _numeric_core(option_text or blob)
    for _label, text in choices:
        if _normalize_choice_text(text) == norm_answer:
            return True
        opt_num = _numeric_core(text)
        if answer_num and opt_num and answer_num == opt_num:
            return True
    return False


def _format_mcq_options(choices: list[tuple[str, str]]) -> str:
    return "; ".join(f"({label}) {text}" for label, text in choices)


def required_subpart_labels(text: str) -> list[str]:
    """Printed compulsory sub-part labels the student must all answer.

    Skips 4-option MCQs. Capital (A)/(B) only count as required parts when
    there are three or more (two capitals are treated as internal choice).
    Algebra such as (a+b)^2 does not match the task-label regex.
    """
    if not text or _is_four_option_mcq(text):
        return []

    seen: dict[str, None] = {}

    def _add(label: str) -> None:
        key = label.lower()
        if key not in seen:
            seen[key] = None

    for match in _LINE_LETTER_SUBPART_RE.finditer(text):
        _add(match.group(1))
    for match in _INLINE_LETTER_TASK_RE.finditer(text):
        _add(match.group(1))
    for match in _LINE_ROMAN_SUBPART_RE.finditer(text):
        _add(match.group(1).lower())

    unique_capitals: list[str] = []
    for match in _CAPITAL_TASK_RE.finditer(text):
        label = match.group(1)
        if label not in unique_capitals:
            unique_capitals.append(label)
    if len(unique_capitals) >= 3:
        for label in unique_capitals:
            _add(label)

    labels = list(seen)
    return labels if len(labels) >= 2 else []


def final_answer_has_labels(final_answer: str | None, labels: list[str]) -> bool:
    """True when every required label appears parenthesised in finalAnswer."""
    blob = final_answer or ""
    if not labels:
        return True
    for label in labels:
        if not re.search(rf"\(\s*{re.escape(label)}\s*\)", blob, flags=re.IGNORECASE):
            return False
    return True


def _format_label_list(labels: list[str]) -> str:
    return ", ".join(f"({label})" for label in labels)


def _marks_for(setup: QuestionOnlySetup, question_number: str) -> float:
    target = normalize_question_number(question_number)
    for mark in setup.marks:
        if normalize_question_number(mark.questionNumber) == target:
            return mark.maxMarks
    return 1.0


def _usable_steps(solution: QuestionSolution) -> list[SolutionStep]:
    return [
        step
        for step in (solution.steps or [])
        if isinstance(step.id, str) and isinstance(step.text, str) and step.text.strip()
    ]


def _join_step_text(steps: list[SolutionStep]) -> str:
    return "\n\n".join(step.text.strip() for step in steps if step.text.strip())


def synthesize_steps_from_answer(solution: QuestionSolution) -> list[SolutionStep] | None:
    """Build minimal steps when the LLM returns finalAnswer/keyIdea but empty body."""
    final = (solution.finalAnswer or "").strip()
    idea = (solution.keyIdea or "").strip()
    if not final and not idea:
        return None
    steps: list[SolutionStep] = []
    if idea:
        steps.append(SolutionStep(id="s1", text=idea))
    if final:
        steps.append(
            SolutionStep(
                id=f"s{len(steps) + 1}",
                text=final if not idea else f"Final answer: {final}",
            )
        )
    return steps or None


def solver_output_to_question_solution(output: SolverOutput) -> QuestionSolution | None:
    """Map continuous solver JSON onto QuestionSolution (one synthesized step)."""
    text = (output.solution or "").strip()
    final = (output.finalAnswer or "").strip() or None
    idea = (output.keyIdea or "").strip() or None
    if not text:
        synthesized = synthesize_steps_from_answer(
            QuestionSolution(finalAnswer=final, keyIdea=idea)
        )
        if not synthesized:
            return None
        logger.info("Synthesized solution text from finalAnswer/keyIdea")
        text = _join_step_text(synthesized)
    return QuestionSolution(
        solution=text,
        steps=[SolutionStep(id="s1", text=text)],
        finalAnswer=final,
        keyIdea=idea,
    )


def coerce_question_solution(solution: QuestionSolution) -> QuestionSolution | None:
    """Return a solution with non-empty steps, filling continuous text when needed."""
    text = (solution.solution or "").strip()
    steps = _usable_steps(solution)
    if not text and steps:
        text = _join_step_text(steps)
    if steps:
        return QuestionSolution(
            solution=text or None,
            steps=steps,
            finalAnswer=solution.finalAnswer,
            keyIdea=solution.keyIdea,
        )
    synthesized = synthesize_steps_from_answer(solution)
    if not synthesized:
        if not text:
            return None
        synthesized = [SolutionStep(id="s1", text=text)]
    if not text:
        text = _join_step_text(synthesized)
        logger.info("Synthesized %d step(s) from finalAnswer/keyIdea", len(synthesized))
    return QuestionSolution(
        solution=text or None,
        steps=synthesized,
        finalAnswer=solution.finalAnswer,
        keyIdea=solution.keyIdea,
    )


def _build_prompt(
    setup: QuestionOnlySetup, index: int
) -> tuple[str, str, list[str], list[tuple[str, str]]]:
    question = setup.questions[index]
    stem = format_question_text(question.passage, question.question)
    prompt = format_prompt_template(
        prompts_for(setup.subject).solver,
        class_audience=render_class_audience(setup.classLevel),
        question_number=question.questionNumber,
        max_marks=_marks_for(setup, question.questionNumber),
        question=stem,
    )
    labels = required_subpart_labels(stem)
    choices: list[tuple[str, str]] = []
    if question.orBranches and len(question.orBranches) == 2:
        prompt += format_prompt_template(
            _INTERNAL_CHOICE_ADDENDUM,
            label_a=question.orBranches[0].label,
            label_b=question.orBranches[1].label,
        )
        labels = []
    else:
        choices = parse_mcq_choices(stem)
        if choices:
            prompt += format_prompt_template(
                _MCQ_ALLOWED_ADDENDUM,
                options=_format_mcq_options(choices),
            )
            labels = []
        elif labels:
            prompt += format_prompt_template(
                _REQUIRED_SUBPART_ADDENDUM,
                labels=_format_label_list(labels),
            )
    if is_proof_question(stem):
        prompt += _PROOF_ADDENDUM
    return prompt, question.questionNumber, labels, choices


async def _call_solver(prompt: str, question_number: str) -> SolverOutput | None:
    deployment, api_version = solver_deployment()
    try:
        with trace_label(f"solve_q{question_number}"):
            return await structured(
                prompt,
                SolverOutput,
                deployment=deployment,
                api_version=api_version,
            )
    except Exception:
        logger.exception("solver failed for question %s", question_number)
        return None


async def _solve_one(
    setup: QuestionOnlySetup,
    index: int,
    semaphore: asyncio.Semaphore,
) -> ModelSolution | None:
    prompt, question_number, labels, choices = _build_prompt(setup, index)
    async with semaphore:
        output = await _call_solver(prompt, question_number)
        if output is None:
            return None

        coerced = solver_output_to_question_solution(output)
        if coerced is None:
            logger.warning(
                "solver returned empty solution for question %s; retrying once",
                question_number,
            )
            retry = await _call_solver(prompt + _RETRY_ADDENDUM, question_number)
            if retry is None:
                return None
            coerced = solver_output_to_question_solution(retry)
            if coerced is None:
                logger.warning(
                    "solver retry still empty for question %s",
                    question_number,
                )
                return None
        elif labels and not final_answer_has_labels(coerced.finalAnswer, labels):
            logger.warning(
                "solver finalAnswer missing required sub-part labels %s for question %s; retrying once",
                labels,
                question_number,
            )
            retry_prompt = prompt + format_prompt_template(
                _SUBPART_RETRY_ADDENDUM,
                labels=_format_label_list(labels),
            )
            retry = await _call_solver(retry_prompt, question_number)
            if retry is not None:
                relabeled = solver_output_to_question_solution(retry)
                if relabeled is not None:
                    coerced = relabeled
        elif choices and not final_answer_matches_choice(coerced.finalAnswer, choices):
            logger.warning(
                "solver finalAnswer not among printed MCQ options for question %s; retrying once",
                question_number,
            )
            retry_prompt = prompt + format_prompt_template(
                _MCQ_RETRY_ADDENDUM,
                options=_format_mcq_options(choices),
            )
            retry = await _call_solver(retry_prompt, question_number)
            if retry is not None:
                relisted = solver_output_to_question_solution(retry)
                if relisted is not None:
                    coerced = relisted

    return ModelSolution(
        questionNumber=question_number,
        solution=coerced.solution,
        steps=coerced.steps,
        finalAnswer=coerced.finalAnswer,
        keyIdea=coerced.keyIdea,
    )


async def solve_questions(setup: QuestionOnlySetup) -> list[ModelSolution]:
    """Solve every setup question concurrently; failed questions are omitted."""
    semaphore = asyncio.Semaphore(SOLVER_CONCURRENCY)
    results = await asyncio.gather(
        *(_solve_one(setup, index, semaphore) for index in range(len(setup.questions)))
    )
    return [solution for solution in results if solution is not None]
