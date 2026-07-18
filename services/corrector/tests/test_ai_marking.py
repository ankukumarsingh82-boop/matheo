"""Tests for AI marking with mocked LLM and prompt regressions."""

import asyncio
from unittest.mock import AsyncMock, patch

from app.ai_marking import AI_MARKING_PROMPT, mark_with_ai, render_solution_for_prompt
from app.schemas import (
    AiMarkingResult,
    ConceptualWeakness,
    MatchedQuestionAnswer,
    QuestionSolution,
    SolutionStep,
)
from app.utils import format_prompt_template


def test_mark_with_ai_no_attempt():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Solve x^2 = 4",
        maxMarks=3,
        noAttempt=True,
    )
    marked = asyncio.run(mark_with_ai(item))
    assert marked.result.awardedMarks == 0
    assert marked.result.totalMarks == 3
    assert "could not find any work" in marked.result.overallFeedback.lower()
    assert marked.rendered_prompt is None


def test_mark_with_ai_caps_awarded_marks():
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
        marked = asyncio.run(mark_with_ai(item))
    assert marked.result.awardedMarks == 3
    assert marked.rendered_prompt is not None
    assert "x = 2" in marked.rendered_prompt
    assert "Solve x^2 = 4" in marked.rendered_prompt


def test_mark_with_ai_returns_weaknesses():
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
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))
    assert len(marked.result.conceptualWeaknesses) == 1
    assert marked.result.conceptualWeaknesses[0].area == "factorisation"
    assert marked.rendered_prompt is not None
    assert "(x+2)(x-3)" in marked.rendered_prompt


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
        extraction_confidence=0.9,
        evidence_model_version="test",
        evidence_prompt_version="test",
    )
    assert "Model solution (answer key):" in rendered
    assert "s1. Use the rule." in rendered
    assert "solutionFocus" not in rendered
    assert "firstErrorStep" not in rendered
    assert "DEPEND" in rendered.upper() or "depend" in rendered
    assert "13-15" in rendered or "13–15" in rendered
    assert "{solution}" not in rendered
    assert "{student_work}" not in rendered
