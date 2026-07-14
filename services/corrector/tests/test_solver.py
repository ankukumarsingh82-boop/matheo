"""Tests for the homework solver prompt and schemas."""

from app.prompts import SOLVER_PROMPT
from app.schemas import ModelSolution, QuestionSolution, SolutionStep, SolveResult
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
