"""Tests for AI marking with mocked LLM and prompt regressions."""

from unittest.mock import AsyncMock, patch

import pytest

from app.ai_marking import AI_MARKING_PROMPT, mark_with_ai, render_solution_for_prompt
from app.schemas import (
    AiMarkingResult,
    ConceptualWeakness,
    MatchedQuestionAnswer,
    QuestionSolution,
    SolutionFocus,
    SolutionStep,
)
from app.utils import format_prompt_template


@pytest.mark.asyncio
async def test_mark_with_ai_no_attempt():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Solve x^2 = 4",
        maxMarks=3,
        noAttempt=True,
    )
    result = await mark_with_ai(item)
    assert result.awardedMarks == 0
    assert result.totalMarks == 3
    assert "could not find any work" in result.overallFeedback.lower()
    assert result.solutionFocus is None
    assert result.firstErrorStep is None


@pytest.mark.asyncio
async def test_mark_with_ai_caps_awarded_marks():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Solve x^2 = 4",
        maxMarks=3,
        studentWork="x = 2",
        studentAnswer="x = 2",
        hasStudentWork=True,
    )
    mock_result = AiMarkingResult(
        awardedMarks=10,
        totalMarks=3,
        finalAnswerCorrect=True,
        overallFeedback="Good",
        markingRationale="Correct",
        strengths=["Correct method"],
        conceptualWeaknesses=[],
        improvementFocus="",
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_result
        result = await mark_with_ai(item)
    assert result.awardedMarks == 3


@pytest.mark.asyncio
async def test_mark_with_ai_returns_weaknesses():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Factorise x^2 - 4",
        maxMarks=4,
        studentWork="(x+2)(x-3)",
        studentAnswer="(x+2)(x-3)",
        hasStudentWork=True,
    )
    mock_result = AiMarkingResult(
        awardedMarks=2,
        totalMarks=4,
        finalAnswerCorrect=False,
        overallFeedback="Partial credit",
        markingRationale="Wrong factor pair",
        strengths=["Attempted factorisation"],
        conceptualWeaknesses=[
            ConceptualWeakness(
                area="factorisation",
                description="Incorrect pair of factors",
                severity="moderate",
                evidence="(x+2)(x-3)",
                remediation="Review difference of squares",
            )
        ],
        improvementFocus="Practice factorising quadratics",
        firstErrorStep="(x+2)(x-3)",
        solutionFocus=SolutionFocus(stepIds=["s2"], note="Check the factor pair carefully."),
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_result
        result = await mark_with_ai(item)
    assert len(result.conceptualWeaknesses) == 1
    assert result.conceptualWeaknesses[0].area == "factorisation"
    # Without a model solution, solutionFocus is cleared.
    assert result.solutionFocus is None


@pytest.mark.asyncio
async def test_mark_with_ai_keeps_valid_solution_focus():
    solution = QuestionSolution(
        steps=[
            SolutionStep(id="s1", text="Write as a difference of squares."),
            SolutionStep(id="s2", text="Factors are (x-2)(x+2)."),
        ],
        finalAnswer="(x-2)(x+2)",
    )
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Factorise x^2 - 4",
        maxMarks=4,
        studentWork="(x+2)(x-3)",
        hasStudentWork=True,
        solution=solution,
    )
    mock_result = AiMarkingResult(
        awardedMarks=1,
        totalMarks=4,
        finalAnswerCorrect=False,
        overallFeedback="Mistake in the factors.",
        markingRationale="Wrong second factor",
        strengths=[],
        conceptualWeaknesses=[],
        improvementFocus="Practice factor pairs",
        firstErrorStep="(x+2)(x-3)",
        solutionFocus=SolutionFocus(
            stepIds=["s2", "bogus"],
            note="Look at step s2. The correct factors are (x-2)(x+2).",
        ),
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_result
        result = await mark_with_ai(item)
    assert result.solutionFocus is not None
    assert result.solutionFocus.stepIds == ["s2"]
    assert "s2" in result.solutionFocus.note


def test_render_solution_for_prompt():
    text = render_solution_for_prompt(
        QuestionSolution(
            steps=[SolutionStep(id="s1", text="First step."), SolutionStep(id="s2", text="Second.")],
            finalAnswer="42",
            keyIdea="Use the rule carefully.",
        )
    )
    assert "s1. First step." in text
    assert "s2. Second." in text
    assert "Final answer: 42" in text
    assert "Key idea: Use the rule carefully." in text
    assert "(none provided" in render_solution_for_prompt(None)


def test_marking_prompt_includes_solution_and_style_rules():
    rendered = format_prompt_template(
        AI_MARKING_PROMPT,
        max_marks=3,
        question_number="1",
        question="Differentiate sin x",
        solution="s1. Use the rule.\ns2. Answer is cos x.",
        student_work="d/dx(sin x) = -cos x",
        student_answer="-cos x",
        ocr_slice="(none)",
    )
    assert "Model solution (answer key):" in rendered
    assert "s1. Use the rule." in rendered
    assert "solutionFocus" in rendered
    assert "firstErrorStep" in rendered
    assert "DEPEND" in rendered.upper() or "depend" in rendered
    assert "13-15" in rendered or "13–15" in rendered
    assert "{solution}" not in rendered
    assert "{student_work}" not in rendered


def test_solution_focus_schema_round_trip():
    result = AiMarkingResult(
        awardedMarks=1,
        totalMarks=3,
        overallFeedback="Almost.",
        markingRationale="Wrong derivative sign",
        firstErrorStep="d/dx(sin x) = -cos x",
        solutionFocus=SolutionFocus(
            stepIds=["s1"],
            note="Read the sine derivative rule carefully.",
        ),
    )
    dumped = result.model_dump()
    restored = AiMarkingResult.model_validate(dumped)
    assert restored.solutionFocus is not None
    assert restored.solutionFocus.stepIds == ["s1"]
    assert restored.firstErrorStep == "d/dx(sin x) = -cos x"
