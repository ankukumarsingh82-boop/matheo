"""Tests for AI marking with mocked LLM and prompt regressions."""

import asyncio
from unittest.mock import AsyncMock, patch

from app.ai_marking import (
    AI_MARKING_PROMPT,
    mark_with_ai,
    render_internal_choice_rules,
    render_solution_for_prompt,
)
from app.method_align import AlignWithPrompt
from app.schemas import (
    AiMarkingResult,
    ConceptualWeakness,
    MarkingCriterion,
    MarkingStepResult,
    MatchedQuestionAnswer,
    MethodAlignmentResult,
    OrBranch,
    QuestionSolution,
    SolutionStep,
)
from app.utils import format_prompt_template


def _alignment(
    *,
    method_id: str = "direct",
    method_label: str = "direct method",
    can_reach: bool = True,
    criteria: list[MarkingCriterion] | None = None,
    steps: list[SolutionStep] | None = None,
) -> MethodAlignmentResult:
    if criteria is None:
        criteria = [
            MarkingCriterion(stepId="s1", order=1, criterion="Correct approach", maxMarks=1.5),
            MarkingCriterion(stepId="s2", order=2, criterion="Final answer", maxMarks=1.5),
        ]
    return MethodAlignmentResult(
        methodId=method_id,
        methodLabel=method_label,
        canReachCorrectAnswer=can_reach,
        validityReason="ok" if can_reach else "dead end",
        alignedSolution=QuestionSolution(
            steps=steps
            or [
                SolutionStep(id="s1", text="Work the problem."),
                SolutionStep(id="s2", text="Conclude."),
            ],
            finalAnswer="x = 2",
            keyIdea="Use the rule.",
        )
        if can_reach
        else QuestionSolution(),
        criteria=criteria,
    )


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
    alignment = _alignment(
        criteria=[
            MarkingCriterion(stepId="s1", order=1, criterion="Solve equation", maxMarks=3),
        ]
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
        stepResults=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="Solve equation",
                maxMarks=3,
                awardedMarks=10,
                status="AWARDED",
                evidenceQuote="x = 2",
                reason="Correct",
                isSatisfied=True,
            )
        ],
    )
    with (
        patch(
            "app.ai_marking.align_method",
            new_callable=AsyncMock,
            return_value=AlignWithPrompt(result=alignment, rendered_prompt="ALIGN"),
        ),
        patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured,
    ):
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))
    assert marked.result.awardedMarks == 3
    assert marked.rendered_prompt is not None
    assert "x = 2" in marked.rendered_prompt
    assert "Solve x^2 = 4" in marked.rendered_prompt
    assert "=== METHOD ALIGNMENT PROMPT ===" in marked.rendered_prompt
    assert "=== MARKING PROMPT ===" in marked.rendered_prompt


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
    alignment = _alignment(
        criteria=[
            MarkingCriterion(stepId="s1", order=1, criterion="Factor pair", maxMarks=2),
            MarkingCriterion(stepId="s2", order=2, criterion="Final factors", maxMarks=2),
        ]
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
        stepResults=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="Factor pair",
                maxMarks=2,
                awardedMarks=2,
                status="AWARDED",
                evidenceQuote="(x+2)(x-3)",
                reason="Attempted",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="s2",
                order=2,
                criterion="Final factors",
                maxMarks=2,
                awardedMarks=0,
                status="DEDUCTED",
                evidenceQuote="(x+2)(x-3)",
                reason="Wrong pair",
                isSatisfied=False,
            ),
        ],
    )
    with (
        patch(
            "app.ai_marking.align_method",
            new_callable=AsyncMock,
            return_value=AlignWithPrompt(result=alignment, rendered_prompt="ALIGN"),
        ),
        patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured,
    ):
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
    assert "none provided" in render_solution_for_prompt(None).lower()


def test_marking_prompt_uses_fixed_criteria_not_invented_model_steps():
    rendered = format_prompt_template(
        AI_MARKING_PROMPT,
        max_marks=5,
        question_number="3",
        question="Find dy/dx",
        internal_choice_rules="",
        aligned_solution="s1. Differentiate implicitly.",
        fixed_criteria="s1 (order 1, max 2): Differentiate implicitly\ns2 (order 2, max 1.5): Isolate dy/dx\ns3 (order 3, max 1.5): Use given relation",
        method_id="implicit_differentiation",
        method_label="implicit differentiation",
        can_reach="yes",
        validity_reason="Valid path to the answer",
        strategy_used="implicit differentiation",
        student_work="product rule ...",
        student_answer="unsimplified",
        ocr_slice="(none)",
        extraction_confidence=0.9,
        evidence_model_version="test",
        evidence_prompt_version="test",
    )
    assert "Fixed criteria (evaluate ONLY these" in rendered
    assert "Do not invent, rename, re-order, or re-split criteria" in rendered
    assert "Prefer criteria from the model solution steps" not in rendered
    assert "Model solution (answer key):" not in rendered
    assert "Method-aligned reference solution" in rendered
    assert "s1 (order 1, max 2): Differentiate implicitly" in rendered
    assert "DEPEND" in rendered.upper() or "depend" in rendered
    assert "13-15" in rendered or "13–15" in rendered
    assert "{fixed_criteria}" not in rendered
    assert "{student_work}" not in rendered


def test_mark_with_ai_valid_method_keeps_aligned_criteria():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="3",
        questionLabel="Q3",
        question="Find dy/dx given the relation",
        maxMarks=5,
        studentWork="implicit differentiation working",
        studentAnswer="unsimplified dy/dx",
        hasStudentWork=True,
        solution=QuestionSolution(
            steps=[SolutionStep(id="s1", text="Square both sides.")],
            finalAnswer="-1/(1+x)^2",
            keyIdea="Square first",
        ),
    )
    criteria = [
        MarkingCriterion(
            stepId="s1",
            order=1,
            criterion="Differentiate implicitly and form equation with dy/dx",
            maxMarks=2,
        ),
        MarkingCriterion(
            stepId="s2",
            order=2,
            criterion="Rearrange algebraically to isolate dy/dx",
            maxMarks=1.5,
        ),
        MarkingCriterion(
            stepId="s3",
            order=3,
            criterion="Use the given relation to simplify",
            maxMarks=1.5,
        ),
    ]
    alignment = _alignment(
        method_id="implicit_differentiation",
        method_label="implicit differentiation",
        can_reach=True,
        criteria=criteria,
        steps=[
            SolutionStep(id="s1", text="Differentiate both terms."),
            SolutionStep(id="s2", text="Isolate dy/dx."),
            SolutionStep(id="s3", text="Substitute the relation."),
        ],
    )
    mock_result = AiMarkingResult(
        awardedMarks=3.5,
        totalMarks=5,
        finalAnswerCorrect=False,
        overallFeedback="Good start",
        markingRationale="Stopped before substitution",
        strengths=["Differentiated correctly"],
        conceptualWeaknesses=[],
        improvementFocus="Finish the substitution",
        stepResults=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="Differentiate implicitly and form equation with dy/dx",
                maxMarks=2,
                awardedMarks=2,
                status="AWARDED",
                evidenceQuote="product rule",
                reason="Correct",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="s2",
                order=2,
                criterion="Rearrange algebraically to isolate dy/dx",
                maxMarks=1.5,
                awardedMarks=1.5,
                status="AWARDED",
                evidenceQuote="collected dy/dx",
                reason="Correct",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="s3",
                order=3,
                criterion="Use the given relation to simplify",
                maxMarks=1.5,
                awardedMarks=0,
                status="NOT_ATTEMPTED",
                evidenceQuote="(none)",
                reason="Missing",
                isSatisfied=False,
            ),
        ],
    )
    with (
        patch(
            "app.ai_marking.align_method",
            new_callable=AsyncMock,
            return_value=AlignWithPrompt(result=alignment, rendered_prompt="ALIGN"),
        ),
        patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured,
    ):
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))

    assert marked.result.awardedMarks == 3.5
    assert [s.criterion for s in marked.result.stepResults] == [c.criterion for c in criteria]
    assert marked.result.evidence is not None
    assert marked.result.evidence.cognitive.strategyUsed == "implicit differentiation"
    assert "Differentiate implicitly and form equation with dy/dx" in marked.rendered_prompt
    assert "Prefer criteria from the model solution steps" not in marked.rendered_prompt


def test_mark_with_ai_invalid_method_uses_thin_criteria():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="2",
        questionLabel="Q2",
        question="Prove the identity",
        maxMarks=4,
        studentWork="random wrong theorem",
        studentAnswer="?",
        hasStudentWork=True,
    )
    criteria = [
        MarkingCriterion(stepId="s1", order=1, criterion="Local technique attempt", maxMarks=1),
        MarkingCriterion(
            stepId="s2",
            order=2,
            criterion="Correct final answer / required outcome",
            maxMarks=3,
        ),
    ]
    alignment = _alignment(
        method_id="invalid_approach",
        method_label="invalid approach",
        can_reach=False,
        criteria=criteria,
    )
    mock_result = AiMarkingResult(
        awardedMarks=0.5,
        totalMarks=4,
        finalAnswerCorrect=False,
        overallFeedback="Method cannot reach the answer",
        markingRationale="Thin credit only",
        strengths=[],
        conceptualWeaknesses=[],
        improvementFocus="Use a valid method",
        stepResults=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="Local technique attempt",
                maxMarks=1,
                awardedMarks=0.5,
                status="PARTIAL",
                evidenceQuote="random wrong theorem",
                reason="Some algebra",
                isSatisfied=False,
            ),
            MarkingStepResult(
                stepId="s2",
                order=2,
                criterion="Correct final answer / required outcome",
                maxMarks=3,
                awardedMarks=0,
                status="NOT_ATTEMPTED",
                evidenceQuote="(none)",
                reason="Wrong",
                isSatisfied=False,
            ),
        ],
    )
    with (
        patch(
            "app.ai_marking.align_method",
            new_callable=AsyncMock,
            return_value=AlignWithPrompt(result=alignment, rendered_prompt="ALIGN"),
        ),
        patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured,
    ):
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))

    assert marked.result.awardedMarks == 0.5
    assert [s.criterion for s in marked.result.stepResults] == [c.criterion for c in criteria]
    assert "Method can reach correct answer: no" in marked.rendered_prompt
    assert "thin / invalid-method rubric" in marked.rendered_prompt.lower()
    assert marked.result.evidence.cognitive.strategyUsed == "invalid approach"


def test_mark_with_ai_clamps_invented_steps_to_fixed_plan():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Solve",
        maxMarks=3,
        studentWork="work",
        studentAnswer="ans",
        hasStudentWork=True,
    )
    criteria = [
        MarkingCriterion(stepId="s1", order=1, criterion="Setup", maxMarks=1),
        MarkingCriterion(stepId="s2", order=2, criterion="Finish", maxMarks=2),
    ]
    alignment = _alignment(can_reach=True, criteria=criteria)
    # Marker invents a rival-method criterion and wrong labels.
    mock_result = AiMarkingResult(
        awardedMarks=3,
        totalMarks=3,
        finalAnswerCorrect=True,
        overallFeedback="ok",
        markingRationale="ok",
        strengths=[],
        conceptualWeaknesses=[],
        improvementFocus="",
        stepResults=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="WRONG LABEL",
                maxMarks=9,
                awardedMarks=1,
                status="AWARDED",
                evidenceQuote="setup",
                reason="ok",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="extra",
                order=99,
                criterion="Square first (invented)",
                maxMarks=5,
                awardedMarks=5,
                status="AWARDED",
                evidenceQuote="no",
                reason="invented",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="s2",
                order=2,
                criterion="also wrong",
                maxMarks=1,
                awardedMarks=2,
                status="AWARDED",
                evidenceQuote="finish",
                reason="ok",
                isSatisfied=True,
            ),
        ],
    )
    with (
        patch(
            "app.ai_marking.align_method",
            new_callable=AsyncMock,
            return_value=AlignWithPrompt(result=alignment, rendered_prompt="ALIGN"),
        ),
        patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured,
    ):
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))

    assert len(marked.result.stepResults) == 2
    assert [s.stepId for s in marked.result.stepResults] == ["s1", "s2"]
    assert [s.criterion for s in marked.result.stepResults] == ["Setup", "Finish"]
    assert [s.maxMarks for s in marked.result.stepResults] == [1.0, 2.0]
    assert marked.result.stepResults[0].awardedMarks == 1.0
    assert marked.result.stepResults[1].awardedMarks == 2.0
    assert marked.result.awardedMarks == 3.0
    assert "Square first (invented)" not in [s.criterion for s in marked.result.stepResults]


def _or_item(**overrides) -> MatchedQuestionAnswer:
    defaults = dict(
        index=0,
        questionNumber="31",
        questionLabel="Q31",
        question="Find the incomes.\nOR\nSolve the system graphically.",
        maxMarks=5,
        studentWork="graphical solution working",
        studentAnswer="x = 1, y = 1",
        hasStudentWork=True,
        orBranches=[
            OrBranch(label="A", text="Find the incomes."),
            OrBranch(label="B", text="Solve the system graphically."),
        ],
        hasInternalChoice=True,
    )
    defaults.update(overrides)
    return MatchedQuestionAnswer(**defaults)


def test_render_internal_choice_rules_present_only_for_or_questions():
    rules = render_internal_choice_rules(_or_item())
    assert "EITHER alternative (A) OR (B)" in rules
    assert "HIGHER of the two" in rules
    assert "Never add the two scores" in rules
    assert "full 5.0 marks" in rules or "full 5 marks" in rules

    plain = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Solve x^2 = 4",
        maxMarks=3,
    )
    assert render_internal_choice_rules(plain) == ""


def test_mark_with_ai_injects_internal_choice_rules():
    """Student attempting only branch B must be markable for full credit."""
    item = _or_item()
    alignment = _alignment(
        criteria=[
            MarkingCriterion(stepId="s1", order=1, criterion="Solve system", maxMarks=5),
        ]
    )
    mock_result = AiMarkingResult(
        awardedMarks=5,
        totalMarks=5,
        finalAnswerCorrect=True,
        overallFeedback="Counted alternative (B).",
        markingRationale="Correct",
        strengths=["Correct graph"],
        conceptualWeaknesses=[],
        improvementFocus="",
        stepResults=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="Solve system",
                maxMarks=5,
                awardedMarks=5,
                status="AWARDED",
                evidenceQuote="x = 1, y = 1",
                reason="Correct",
                isSatisfied=True,
            )
        ],
    )
    with (
        patch(
            "app.ai_marking.align_method",
            new_callable=AsyncMock,
            return_value=AlignWithPrompt(result=alignment, rendered_prompt="ALIGN"),
        ),
        patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured,
    ):
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))

    # Full credit is possible for a single attempted branch.
    assert marked.result.awardedMarks == 5
    # Best-of rules were injected into the rendered marking prompt.
    assert marked.rendered_prompt is not None
    assert "HIGHER of the two" in marked.rendered_prompt
    assert "Never add the two scores" in marked.rendered_prompt
    assert "{internal_choice_rules}" not in marked.rendered_prompt


def test_mark_with_ai_no_internal_choice_rules_for_plain_question():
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
    alignment = _alignment()
    mock_result = AiMarkingResult(
        awardedMarks=3,
        totalMarks=3,
        finalAnswerCorrect=True,
        overallFeedback="Good",
        markingRationale="Correct",
        strengths=[],
        conceptualWeaknesses=[],
        improvementFocus="",
        stepResults=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="Correct approach",
                maxMarks=1.5,
                awardedMarks=1.5,
                status="AWARDED",
                evidenceQuote="x = 2",
                reason="ok",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="s2",
                order=2,
                criterion="Final answer",
                maxMarks=1.5,
                awardedMarks=1.5,
                status="AWARDED",
                evidenceQuote="x = 2",
                reason="ok",
                isSatisfied=True,
            ),
        ],
    )
    with (
        patch(
            "app.ai_marking.align_method",
            new_callable=AsyncMock,
            return_value=AlignWithPrompt(result=alignment, rendered_prompt="ALIGN"),
        ),
        patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured,
    ):
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))

    assert marked.rendered_prompt is not None
    assert "HIGHER of the two" not in marked.rendered_prompt
    assert "{internal_choice_rules}" not in marked.rendered_prompt
