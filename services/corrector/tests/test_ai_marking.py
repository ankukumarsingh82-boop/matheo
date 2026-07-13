"""Tests for AI marking with mocked LLM."""

from unittest.mock import AsyncMock, patch

import pytest

from app.ai_marking import mark_with_ai
from app.schemas import AiMarkingResult, ConceptualWeakness, MatchedQuestionAnswer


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
    assert "No attempt" in result.overallFeedback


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
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_result
        result = await mark_with_ai(item)
    assert len(result.conceptualWeaknesses) == 1
    assert result.conceptualWeaknesses[0].area == "factorisation"
