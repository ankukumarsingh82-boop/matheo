"""Tests for the homework solver prompt, salvage, and schemas."""

import asyncio
from unittest.mock import AsyncMock, patch

from app.prompts import SOLVER_PROMPT
from app.schemas import (
    ExtractedQuestion,
    ModelSolution,
    OrBranch,
    QuestionMarks,
    QuestionOnlySetup,
    QuestionSolution,
    SolutionStep,
    SolveResult,
)
from app.solver import coerce_question_solution, synthesize_steps_from_answer, solve_questions
from app.utils import format_prompt_template


def test_solver_prompt_format_substitutes_fields():
    rendered = format_prompt_template(
        SOLVER_PROMPT,
        question_number="3(a)",
        max_marks=2,
        question=r"Differentiate \(\sin x\).",
    )
    assert "3(a)" in rendered
    assert "2 marks" in rendered
    assert r"\(\sin x\)" in rendered
    assert '"id": "s1"' in rendered
    assert "13-year-old" in rendered
    assert "MUST be a non-empty array" in rendered
    assert "{question}" not in rendered
    assert "{question_number}" not in rendered


def test_model_solution_schema_round_trip():
    solution = ModelSolution(
        questionNumber="1",
        steps=[
            SolutionStep(id="s1", text="Use the product rule."),
            SolutionStep(id="s2", text=r"Answer is \(\cos x\)."),
        ],
        finalAnswer=r"\(\cos x\)",
        keyIdea="The derivative of sin x is cos x.",
    )
    payload = SolveResult(items=[solution]).model_dump()
    restored = SolveResult.model_validate(payload)
    assert restored.items[0].questionNumber == "1"
    assert restored.items[0].steps[0].id == "s1"
    assert QuestionSolution.model_validate(restored.items[0].model_dump(exclude={"questionNumber"}))


def test_synthesize_steps_from_final_answer():
    steps = synthesize_steps_from_answer(
        QuestionSolution(steps=[], finalAnswer="(c) 1", keyIdea=None)
    )
    assert steps is not None
    assert len(steps) == 1
    assert steps[0].text == "(c) 1"


def test_coerce_synthesizes_when_steps_empty():
    coerced = coerce_question_solution(
        QuestionSolution(steps=[], finalAnswer="42", keyIdea="Use Pythagoras")
    )
    assert coerced is not None
    assert len(coerced.steps) == 2
    assert coerced.finalAnswer == "42"


def test_coerce_returns_none_when_totally_empty():
    assert coerce_question_solution(QuestionSolution(steps=[], finalAnswer=None, keyIdea=None)) is None


def test_coerce_keeps_existing_steps():
    coerced = coerce_question_solution(
        QuestionSolution(
            steps=[SolutionStep(id="s1", text="Work it out.")],
            finalAnswer="1",
            keyIdea=None,
        )
    )
    assert coerced is not None
    assert coerced.steps[0].text == "Work it out."


def _minimal_setup() -> QuestionOnlySetup:
    return QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber="1",
                questionLabel="Q1",
                question="What is 2+2?",
                confidence=1,
            )
        ],
        marks=[QuestionMarks(questionNumber="1", maxMarks=1)],
    )


def test_solve_questions_salvages_empty_steps_with_final_answer():
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=QuestionSolution(steps=[], finalAnswer="4", keyIdea=None),
    ):
        items = asyncio.run(solve_questions(_minimal_setup()))
    assert len(items) == 1
    assert items[0].questionNumber == "1"
    assert items[0].steps
    assert items[0].steps[0].text == "4"


def test_solve_questions_retries_then_omits_totally_empty():
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=QuestionSolution(steps=[], finalAnswer=None, keyIdea=None),
    ) as mock_structured:
        items = asyncio.run(solve_questions(_minimal_setup()))
    assert items == []
    assert mock_structured.await_count == 2


def test_solver_requests_both_alternatives_for_internal_choice():
    setup = QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber="31",
                questionLabel="Q31",
                question="Find the incomes.\nOR\nSolve the system graphically.",
                confidence=1,
                orBranches=[
                    OrBranch(label="A", text="Find the incomes."),
                    OrBranch(label="B", text="Solve the system graphically."),
                ],
            )
        ],
        marks=[QuestionMarks(questionNumber="31", maxMarks=5)],
    )
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=QuestionSolution(
            steps=[SolutionStep(id="s1", text="(A) ... (B) ...")],
            finalAnswer="(A) Rs 45000 and Rs 36000; (B) x = 1, y = 1",
            keyIdea=None,
        ),
    ) as mock_structured:
        items = asyncio.run(solve_questions(setup))

    assert len(items) == 1
    prompt = mock_structured.await_args_list[0].args[0]
    assert "Solve BOTH alternatives" in prompt
    assert "(A)" in prompt and "(B)" in prompt
    assert "{label_a}" not in prompt


def test_solver_prompt_has_no_internal_choice_addendum_for_plain_question():
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=QuestionSolution(
            steps=[SolutionStep(id="s1", text="2 + 2 = 4.")],
            finalAnswer="4",
            keyIdea=None,
        ),
    ) as mock_structured:
        asyncio.run(solve_questions(_minimal_setup()))
    prompt = mock_structured.await_args_list[0].args[0]
    assert "Solve BOTH alternatives" not in prompt
