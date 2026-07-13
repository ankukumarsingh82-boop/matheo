"""Tests for evidence-ledger AI marking with mocked LLM."""

from unittest.mock import AsyncMock, patch

import pytest

from app.ai_marking import (
    MarkingDecision,
    _LedgerEvaluation,
    _mcq_result,
    mark_with_ai,
)
from app.schemas import (
    ConceptualWeakness,
    MarkingPlanStep,
    MarkingStepResult,
    MatchedQuestionAnswer,
    QuestionMarkingPlan,
)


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
    assert len(result.stepResults) == 1
    assert result.stepResults[0].awardedMarks == 0


@pytest.mark.asyncio
async def test_mark_with_ai_evidence_ledger_sums_decisions():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Solve x^2 = 4",
        maxMarks=4,
        studentWork="x = ±2",
        studentAnswer="x = 2",
        hasStudentWork=True,
    )
    mock_evaluation = _LedgerEvaluation(
        markingDecisions=[
            MarkingDecision(
                order=1,
                label="Correct factorisation approach",
                awardedMarks=2.0,
                marksAtStake=2.0,
                decisionType="AWARD",
                evidenceQuote="x = ±2",
                reason="Valid solution method",
            ),
            MarkingDecision(
                order=2,
                label="Final answer stated",
                awardedMarks=2.0,
                marksAtStake=2.0,
                decisionType="AWARD",
                evidenceQuote="x = 2",
                reason="Correct positive root given",
            ),
        ],
        finalAnswerCorrect=True,
        overallFeedback="Full marks",
        strengths=["Correct method"],
        conceptualWeaknesses=[],
        improvementFocus="",
    )
    with patch("app.ai_marking.structured_marking", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_evaluation
        result = await mark_with_ai(item)
    assert result.awardedMarks == 4
    assert result.markingMode == "evidence_ledger"
    assert len(result.stepResults) == 2


@pytest.mark.asyncio
async def test_mark_with_ai_accepts_alternative_method_labels():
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
    mock_evaluation = _LedgerEvaluation(
        markingDecisions=[
            MarkingDecision(
                order=1,
                label="Attempted factorisation",
                awardedMarks=1.0,
                marksAtStake=2.0,
                decisionType="PARTIAL",
                evidenceQuote="(x+2)(x-3)",
                reason="Factorisation attempted but incorrect pair",
            ),
            MarkingDecision(
                order=2,
                label="Final expression",
                awardedMarks=0.0,
                marksAtStake=2.0,
                decisionType="DEDUCT",
                evidenceQuote="(x+2)(x-3)",
                reason="Incorrect factors for difference of squares",
            ),
        ],
        finalAnswerCorrect=False,
        overallFeedback="Partial credit",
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
    with patch("app.ai_marking.structured_marking", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_evaluation
        result = await mark_with_ai(item)
    assert result.awardedMarks == 1
    assert len(result.conceptualWeaknesses) == 1
    assert result.conceptualWeaknesses[0].area == "factorisation"


@pytest.mark.asyncio
async def test_mark_with_ai_handles_braces_in_student_work():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question=r"If $f(x) = \frac{1}{x}$, find $f'(x)$",
        maxMarks=4,
        studentWork=r"\frac{d}{dx}\left\{\frac{1}{x}\right\} = -\frac{1}{x^2}",
        studentAnswer=r"-\frac{1}{x^2}",
        hasStudentWork=True,
    )
    mock_evaluation = _LedgerEvaluation(
        markingDecisions=[
            MarkingDecision(
                order=1,
                label="Correct derivative",
                awardedMarks=4.0,
                marksAtStake=4.0,
                decisionType="AWARD",
                evidenceQuote=r"-\frac{1}{x^2}",
                reason="Correct",
            )
        ],
        finalAnswerCorrect=True,
        overallFeedback="Full marks",
        strengths=[],
        conceptualWeaknesses=[],
        improvementFocus="",
    )
    with patch("app.ai_marking.structured_marking", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_evaluation
        result = await mark_with_ai(item)
    assert result.awardedMarks == 4
    assert mock_structured.await_count == 1
    assert r"\left\{" in mock_structured.await_args.args[0]


def test_mcq_result_awards_full_or_zero():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Choose the correct option:\n(a) 1\n(b) 2",
        maxMarks=1,
        studentAnswer="B",
        hasStudentWork=True,
    )
    plan = QuestionMarkingPlan(
        questionNumber="1",
        questionType="MCQ",
        maxMarks=1,
        steps=[MarkingPlanStep(stepId="S1", order=1, criterion="Correct option", marks=1)],
        correctOption="B",
    )
    correct = _mcq_result(item, plan, "B", "B")
    wrong = _mcq_result(item, plan, "A", "B")
    assert correct.awardedMarks == 1
    assert wrong.awardedMarks == 0
    assert correct.markingMode == "deterministic_mcq"
