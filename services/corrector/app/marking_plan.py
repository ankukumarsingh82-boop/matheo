from __future__ import annotations

import asyncio
import hashlib
import os
import re
from typing import Literal

from app.llm import structured_marking
from app.schemas import MarkingPlanStep, QuestionMarkingPlan

_MCQ_OPTION_RE = re.compile(
    r"(?:\([a-d]\)|\([A-D]\)|(?:^|\s)[a-d][\).:]|(?:^|\s)[A-D][\).:])",
    re.IGNORECASE | re.MULTILINE,
)

_QUESTION_TYPE_HINTS = {
    "mcq": re.compile(r"\b(choose|select|which of the following|correct option)\b", re.I),
    "numeric": re.compile(r"\b(find the value|calculate|evaluate|compute)\b", re.I),
}


def _plan_cache_key(question: str, max_marks: float) -> str:
    payload = f"{max_marks:.2f}::{question.strip()}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


_PLAN_CACHE_ENABLED = os.getenv("MARKING_PLAN_CACHE_ENABLED", "false").lower() not in ("0", "false", "no")

_plan_cache: dict[str, QuestionMarkingPlan] = {}


def clear_marking_plan_cache() -> None:
    """Drop in-process marking plan results."""
    _plan_cache.clear()

MARKING_PLAN_CONCURRENCY = max(1, int(os.getenv("MARKING_PLAN_CONCURRENCY", "5")))


def detect_question_type(question: str, max_marks: float) -> Literal["MCQ", "SHORT_ANSWER", "LONG_ANSWER", "NUMERIC"]:
    if max_marks <= 1 and len(_MCQ_OPTION_RE.findall(question)) >= 2:
        return "MCQ"
    if _QUESTION_TYPE_HINTS["mcq"].search(question) and len(_MCQ_OPTION_RE.findall(question)) >= 2:
        return "MCQ"
    if max_marks <= 2 and not _QUESTION_TYPE_HINTS["numeric"].search(question):
        return "SHORT_ANSWER"
    if _QUESTION_TYPE_HINTS["numeric"].search(question) and max_marks <= 3:
        return "NUMERIC"
    return "LONG_ANSWER"


def _default_steps(question_type: str, max_marks: float) -> list[MarkingPlanStep]:
    if question_type == "MCQ":
        return [
            MarkingPlanStep(
                stepId="S1",
                order=1,
                criterion="Correct option selected",
                marks=max_marks,
            )
        ]

    if max_marks <= 1:
        return [
            MarkingPlanStep(
                stepId="S1",
                order=1,
                criterion="Correct answer",
                marks=max_marks,
            )
        ]

    if max_marks <= 2:
        return [
            MarkingPlanStep(
                stepId="S1",
                order=1,
                criterion="Correct method or working",
                marks=max(0.5, max_marks - 0.5),
            ),
            MarkingPlanStep(
                stepId="S2",
                order=2,
                criterion="Correct final answer",
                marks=min(0.5, max_marks - max(0.5, max_marks - 0.5)),
            ),
        ]

    setup_marks = round(max_marks * 0.25, 2)
    algebra_marks = round(max_marks * 0.5, 2)
    final_marks = round(max_marks - setup_marks - algebra_marks, 2)
    if final_marks <= 0:
        final_marks = 0.5
        algebra_marks = max_marks - setup_marks - final_marks

    return [
        MarkingPlanStep(
            stepId="S1",
            order=1,
            criterion="Correct setup / identification of method",
            marks=setup_marks,
        ),
        MarkingPlanStep(
            stepId="S2",
            order=2,
            criterion="Correct intermediate working / algebra",
            marks=algebra_marks,
        ),
        MarkingPlanStep(
            stepId="S3",
            order=3,
            criterion="Correct final answer",
            marks=final_marks,
        ),
    ]


MARKING_PLAN_PROMPT = """You are a CBSE mathematics examiner creating a question-specific marking plan.

Given ONE question and its maximum marks, break the expected solution into concrete marking steps for THIS question only.

Return JSON only matching this schema:
{{
  "questionNumber": "{question_number}",
  "questionType": "MCQ|SHORT_ANSWER|LONG_ANSWER|NUMERIC",
  "maxMarks": {max_marks},
  "steps": [
    {{
      "stepId": "S1",
      "order": 1,
      "criterion": "specific observable step for this question",
      "marks": 1.0
    }}
  ],
  "modelSolution": "brief model answer or solution outline",
  "correctOption": "A|B|C|D or null for non-MCQ"
}}

Rules:
- steps[].marks must sum to exactly {max_marks}.
- Use marks in increments of 0.5 only.
- Each criterion MUST describe a specific mathematical step for THIS question (e.g. "correct derivative of cos^3 t", "apply chain rule", "simplify to y = 1").
- Do NOT use generic labels like "Correct setup", "Correct intermediate algebra", or "Correct final answer".
- For MCQ (1 mark): exactly one step worth all marks; set correctOption to the correct letter.
- For 2 marks: typically 1 mark method + 1 mark answer.
- For 3+ marks: 2–5 steps that follow the natural solution path for this question.
- modelSolution should be concise (1–4 lines) and mathematically correct.
- Steps must be checkable from student working, not vague praise.

Question ({question_number}, max {max_marks} marks):
{question}
"""


class _GeneratedPlan(QuestionMarkingPlan):
    pass


def _normalize_plan_steps(plan: QuestionMarkingPlan, max_marks: float) -> QuestionMarkingPlan:
    if not plan.steps:
        plan.steps = _default_steps(plan.questionType, max_marks)
    step_sum = round(sum(step.marks for step in plan.steps), 2)
    if abs(step_sum - max_marks) > 0.01:
        plan.steps = _default_steps(plan.questionType, max_marks)
    plan.maxMarks = max_marks
    for index, step in enumerate(plan.steps, start=1):
        step.order = index
        step.stepId = step.stepId or f"S{index}"
    return plan


async def generate_marking_plan(
    question_number: str,
    question: str,
    max_marks: float,
    *,
    use_cache: bool = False,
    strict: bool = False,
) -> QuestionMarkingPlan:
    cache_key = _plan_cache_key(question, max_marks)
    if use_cache and _PLAN_CACHE_ENABLED and cache_key in _plan_cache:
        return _plan_cache[cache_key]

    question_type = detect_question_type(question, max_marks)
    fallback = QuestionMarkingPlan(
        questionNumber=question_number,
        questionType=question_type,
        maxMarks=max_marks,
        steps=_default_steps(question_type, max_marks),
        modelSolution=None,
        correctOption=None,
    )

    try:
        prompt = MARKING_PLAN_PROMPT.format(
            question_number=question_number,
            max_marks=max_marks,
            question=question,
        )
        generated = await structured_marking(prompt, _GeneratedPlan)
        generated.questionType = generated.questionType or question_type
        plan = _normalize_plan_steps(generated, max_marks)
    except Exception:
        if strict:
            raise
        plan = _normalize_plan_steps(fallback, max_marks)

    if use_cache and _PLAN_CACHE_ENABLED:
        _plan_cache[cache_key] = plan
    return plan


async def generate_marking_plans_for_setup(
    questions: list[tuple[str, str, float]],
    *,
    strict: bool = False,
) -> list[QuestionMarkingPlan]:
    semaphore = asyncio.Semaphore(MARKING_PLAN_CONCURRENCY)

    async def _one(question_number: str, question: str, max_marks: float) -> QuestionMarkingPlan:
        async with semaphore:
            return await generate_marking_plan(
                question_number,
                question,
                max_marks,
                strict=strict,
            )

    return list(
        await asyncio.gather(
            *[_one(question_number, question, max_marks) for question_number, question, max_marks in questions],
        ),
    )
