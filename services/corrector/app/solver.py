"""Pre-solve assignment questions once so marking can reference a model solution.

Runs at publish time (one LLM call per question per assignment, amortized over
all students). Stored steps are shown in the student graded report.
"""

from __future__ import annotations

import asyncio
import logging
import os

from app.llm import structured
from app.prompts import SOLVER_PROMPT
from app.schemas import ModelSolution, QuestionOnlySetup, QuestionSolution, SolutionStep
from app.trace import trace_label
from app.utils import format_prompt_template, format_question_text, normalize_question_number

logger = logging.getLogger(__name__)

SOLVER_CONCURRENCY = max(1, int(os.getenv("SOLVER_CONCURRENCY", "5")))

_RETRY_ADDENDUM = """

IMPORTANT: Your previous reply had no usable working steps.
You MUST return a non-empty "steps" array with clear working (at least 2 steps for
MCQs: reasoning + correct option). Do not return an answer-only response.
"""

_INTERNAL_CHOICE_ADDENDUM = """

Internal choice ("OR"): this question offers TWO alternatives, ({label_a}) and ({label_b}).
Solve BOTH alternatives fully in this single response:
- Prefix the steps of the first alternative with "({label_a})" and the second with "({label_b})".
- In finalAnswer, give both answers labeled "({label_a}) ..." and "({label_b}) ...".
Students answer either alternative, so the marker needs a reference for each.
"""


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


def synthesize_steps_from_answer(solution: QuestionSolution) -> list[SolutionStep] | None:
    """Build minimal steps when the LLM returns finalAnswer/keyIdea but empty steps."""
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


def coerce_question_solution(solution: QuestionSolution) -> QuestionSolution | None:
    """Return a solution with non-empty steps, synthesizing from answer/keyIdea if needed."""
    steps = _usable_steps(solution)
    if steps:
        return QuestionSolution(
            steps=steps,
            finalAnswer=solution.finalAnswer,
            keyIdea=solution.keyIdea,
        )
    synthesized = synthesize_steps_from_answer(solution)
    if not synthesized:
        return None
    logger.info("Synthesized %d step(s) from finalAnswer/keyIdea", len(synthesized))
    return QuestionSolution(
        steps=synthesized,
        finalAnswer=solution.finalAnswer,
        keyIdea=solution.keyIdea,
    )


async def _call_solver(prompt: str, question_number: str) -> QuestionSolution | None:
    try:
        with trace_label(f"solve_q{question_number}"):
            return await structured(prompt, QuestionSolution)
    except Exception:
        logger.exception("solver failed for question %s", question_number)
        return None


async def _solve_one(
    setup: QuestionOnlySetup,
    index: int,
    semaphore: asyncio.Semaphore,
) -> ModelSolution | None:
    question = setup.questions[index]
    prompt = format_prompt_template(
        SOLVER_PROMPT,
        question_number=question.questionNumber,
        max_marks=_marks_for(setup, question.questionNumber),
        question=format_question_text(question.passage, question.question),
    )
    if question.orBranches and len(question.orBranches) == 2:
        prompt += format_prompt_template(
            _INTERNAL_CHOICE_ADDENDUM,
            label_a=question.orBranches[0].label,
            label_b=question.orBranches[1].label,
        )
    async with semaphore:
        solution = await _call_solver(prompt, question.questionNumber)
        if solution is None:
            return None

        coerced = coerce_question_solution(solution)
        if coerced is None:
            # One retry when both steps and answer/keyIdea were empty.
            logger.warning(
                "solver returned empty solution for question %s; retrying once",
                question.questionNumber,
            )
            retry = await _call_solver(prompt + _RETRY_ADDENDUM, question.questionNumber)
            if retry is None:
                return None
            coerced = coerce_question_solution(retry)
            if coerced is None:
                logger.warning(
                    "solver retry still empty for question %s",
                    question.questionNumber,
                )
                return None

    return ModelSolution(
        questionNumber=question.questionNumber,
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
