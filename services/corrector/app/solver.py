"""Pre-solve assignment questions once so marking can reference a model solution.

Runs at publish time (one LLM call per question per assignment, amortized over
all students). The stored steps are later highlighted per-student in the report.
"""

from __future__ import annotations

import asyncio
import logging
import os

from app.llm import structured
from app.prompts import SOLVER_PROMPT
from app.schemas import ModelSolution, QuestionOnlySetup, QuestionSolution
from app.trace import trace_label
from app.utils import format_prompt_template, format_question_text, normalize_question_number

logger = logging.getLogger(__name__)

SOLVER_CONCURRENCY = max(1, int(os.getenv("SOLVER_CONCURRENCY", "5")))


def _marks_for(setup: QuestionOnlySetup, question_number: str) -> float:
    target = normalize_question_number(question_number)
    for mark in setup.marks:
        if normalize_question_number(mark.questionNumber) == target:
            return mark.maxMarks
    return 1.0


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
    async with semaphore:
        try:
            with trace_label(f"solve_q{question.questionNumber}"):
                solution = await structured(prompt, QuestionSolution)
        except Exception:
            logger.exception("solver failed for question %s", question.questionNumber)
            return None
    if not solution.steps:
        logger.warning("solver returned no steps for question %s", question.questionNumber)
        return None
    return ModelSolution(
        questionNumber=question.questionNumber,
        steps=solution.steps,
        finalAnswer=solution.finalAnswer,
        keyIdea=solution.keyIdea,
    )


async def solve_questions(setup: QuestionOnlySetup) -> list[ModelSolution]:
    """Solve every setup question concurrently; failed questions are omitted."""
    semaphore = asyncio.Semaphore(SOLVER_CONCURRENCY)
    results = await asyncio.gather(
        *(_solve_one(setup, index, semaphore) for index in range(len(setup.questions)))
    )
    return [solution for solution in results if solution is not None]
