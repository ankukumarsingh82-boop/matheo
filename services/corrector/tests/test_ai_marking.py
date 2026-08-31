"""Tests for single-pass combined method plan + AI marking."""

import asyncio
from unittest.mock import AsyncMock, patch

from app.ai_marking import (
    AI_MARKING_PROMPT,
    COMBINED_MARK_PROMPT,
    _apply_correct_one_mark_mcq_full_award,
    _normalize_mark_ledger,
    build_combined_mark_prompt,
    mark_with_ai,
    render_class_level_for_prompt,
    render_internal_choice_rules,
    render_solution_for_prompt,
)
from app.method_align import METHOD_ALIGN_PROMPT
from app.schemas import (
    AiMarkingResult,
    CombinedMarkResult,
    ConceptualWeakness,
    MarkingCriterion,
    MarkingStepResult,
    MatchedQuestionAnswer,
    OrBranch,
    QuestionReferenceImage,
    QuestionSolution,
    SolutionStep,
)
from app.utils import format_prompt_template


def _combined(
    *,
    method_id: str = "direct",
    method_label: str = "direct method",
    can_reach: bool = True,
    criteria: list[MarkingCriterion] | None = None,
    step_results: list[MarkingStepResult] | None = None,
    awarded: float = 3.0,
    total: float = 3.0,
    **kwargs,
) -> CombinedMarkResult:
    if criteria is None:
        criteria = [
            MarkingCriterion(stepId="s1", order=1, criterion="Correct approach", maxMarks=1.5),
            MarkingCriterion(stepId="s2", order=2, criterion="Final answer", maxMarks=1.5),
        ]
    if step_results is None:
        step_results = [
            MarkingStepResult(
                stepId=c.stepId,
                order=c.order,
                criterion=c.criterion,
                maxMarks=c.maxMarks,
                awardedMarks=c.maxMarks if awarded >= total else 0,
                status="AWARDED" if awarded >= total else "NOT_ATTEMPTED",
                evidenceQuote="work",
                reason="ok",
                isSatisfied=awarded >= total,
            )
            for c in criteria
        ]
    defaults = dict(
        methodId=method_id,
        methodLabel=method_label,
        canReachCorrectAnswer=can_reach,
        validityReason="ok" if can_reach else "dead end",
        alignedSolution=QuestionSolution(
            steps=[SolutionStep(id="s1", text="Work the problem.")],
            finalAnswer="x = 2",
            keyIdea="Use the rule.",
        )
        if can_reach
        else QuestionSolution(),
        criteria=criteria,
        awardedMarks=awarded,
        totalMarks=total,
        finalAnswerCorrect=awarded >= total,
        overallFeedback="Good",
        markingRationale="Correct",
        strengths=["Correct method"],
        conceptualWeaknesses=[],
        improvementFocus="",
        stepResults=step_results,
    )
    defaults.update(kwargs)
    return CombinedMarkResult(**defaults)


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


def test_combined_prompt_keeps_align_and_mark_continuity():
    """Stitched prompt must still contain characteristic phrases from both old prompts."""
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="3",
        questionLabel="Q3",
        question="Find dy/dx",
        maxMarks=5,
        studentWork="implicit differentiation working",
        studentAnswer="unsimplified",
        hasStudentWork=True,
        solution=QuestionSolution(
            steps=[SolutionStep(id="s1", text="Square both sides.")],
            finalAnswer="-1/(1+x)^2",
            keyIdea="Square first",
        ),
    )
    prompt = build_combined_mark_prompt(
        item,
        student_work="implicit differentiation working",
        student_answer="unsimplified",
    )
    # Part A (align) continuity
    assert "=== PART A: METHOD PLAN ===" in prompt
    assert "preparing a marking plan" in prompt
    assert "never force the official step order" in prompt.lower()
    assert "Final answer: -1/(1+x)^2" in prompt
    assert "Square both sides" not in prompt
    # Part B (mark) continuity
    assert "=== PART B: MARKING ===" in prompt
    assert "error propagation" in prompt.lower() or "DEPEND" in prompt.upper()
    assert "13-15" in prompt or "13–15" in prompt
    assert "conceptualWeaknesses" in prompt
    # 1A: no forced 9-D / Bloom schema
    assert "problem_understanding" not in prompt
    assert "bloomLevel" not in prompt
    assert "Include ALL 9 reasoning dimensions" not in prompt
    # Glue
    assert "single JSON" in prompt.lower() or "ONE response" in prompt
    assert "{question}" not in prompt
    assert "{official_answer_key}" not in prompt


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
    mock_result = _combined(
        criteria=[
            MarkingCriterion(stepId="s1", order=1, criterion="Solve equation", maxMarks=3),
        ],
        step_results=[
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
        awarded=10,
        total=3,
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))
    assert marked.result.awardedMarks == 3
    assert marked.rendered_prompt is not None
    assert "x = 2" in marked.rendered_prompt
    assert "Solve x^2 = 4" in marked.rendered_prompt
    assert "=== PART A: METHOD PLAN ===" in marked.rendered_prompt
    assert "=== PART B: MARKING ===" in marked.rendered_prompt
    mock_structured.assert_awaited_once()
    assert mock_structured.await_args.kwargs.get("images") in (None, [])


def test_mark_with_ai_passes_reference_images():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Read the figure",
        maxMarks=2,
        studentWork="triangle ABC",
        studentAnswer="60",
        hasStudentWork=True,
        referenceImages=[
            QuestionReferenceImage(mimeType="image/png", dataBase64="AAAA", label="Fig 1"),
        ],
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = _combined(
            criteria=[MarkingCriterion(stepId="s1", order=1, criterion="Answer", maxMarks=2)],
            step_results=[
                MarkingStepResult(
                    stepId="s1",
                    order=1,
                    criterion="Answer",
                    maxMarks=2,
                    awardedMarks=2,
                    status="AWARDED",
                    evidenceQuote="60",
                    reason="ok",
                    isSatisfied=True,
                )
            ],
            awarded=2,
            total=2,
        )
        asyncio.run(mark_with_ai(item))
    images = mock_structured.await_args.kwargs.get("images")
    assert images == [{"mimeType": "image/png", "dataBase64": "AAAA", "label": "Fig 1"}]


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
    mock_result = _combined(
        criteria=[
            MarkingCriterion(stepId="s1", order=1, criterion="Factor pair", maxMarks=2),
            MarkingCriterion(stepId="s2", order=2, criterion="Final factors", maxMarks=2),
        ],
        step_results=[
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
        awarded=2,
        total=4,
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
        finalAnswerCorrect=False,
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))
    assert len(marked.result.conceptualWeaknesses) == 1
    assert marked.result.conceptualWeaknesses[0].area == "factorisation"
    assert marked.result.evidence is not None
    assert marked.result.evidence.dimensions == []
    assert marked.result.evidence.cognitive.strategyUsed == "direct method"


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


def test_marking_prompt_part_b_keeps_examiner_rules_without_nine_d():
    rendered = format_prompt_template(
        AI_MARKING_PROMPT,
        max_marks=5,
        question_number="3",
        question="Find dy/dx",
        internal_choice_rules="",
        student_work="product rule ...",
        student_answer="unsimplified",
        ocr_slice="(none)",
        extraction_confidence=0.9,
        class_level="Class 12 (NCERT)",
    )
    assert "Do not invent, rename, re-order, or re-split criteria" in rendered
    assert "Method-aligned reference solution" in rendered
    assert "DEPEND" in rendered.upper() or "depend" in rendered
    assert "13-15" in rendered or "13–15" in rendered
    assert "problem_understanding" not in rendered
    assert "bloomLevel" not in rendered
    assert "{student_work}" not in rendered
    assert "{class_level}" not in rendered
    # Align prompt still exists separately for Part A stitch
    assert "preparing a marking plan" in METHOD_ALIGN_PROMPT
    assert "PART A" in COMBINED_MARK_PROMPT
    assert "First complete this method plan (Part A)" in COMBINED_MARK_PROMPT


def test_normalize_self_consistent_ledger_scales_step_maxes():
    """Extra / mis-scaled steps are normalized to the question max — no prior-plan rebind."""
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
    mock_result = _combined(
        criteria=[
            MarkingCriterion(stepId="s1", order=1, criterion="Setup", maxMarks=1),
            MarkingCriterion(stepId="s2", order=2, criterion="Finish", maxMarks=2),
            MarkingCriterion(stepId="extra", order=3, criterion="Invented", maxMarks=5),
        ],
        step_results=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="Setup",
                maxMarks=1,
                awardedMarks=1,
                status="AWARDED",
                evidenceQuote="setup",
                reason="ok",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="s2",
                order=2,
                criterion="Finish",
                maxMarks=2,
                awardedMarks=2,
                status="AWARDED",
                evidenceQuote="finish",
                reason="ok",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="extra",
                order=3,
                criterion="Invented",
                maxMarks=5,
                awardedMarks=5,
                status="AWARDED",
                evidenceQuote="no",
                reason="invented",
                isSatisfied=True,
            ),
        ],
        awarded=8,
        total=3,
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))

    assert marked.result.totalMarks == 3
    assert abs(sum(s.maxMarks for s in marked.result.stepResults) - 3) < 0.02
    assert marked.result.awardedMarks <= 3.0 + 1e-9
    assert marked.result.awardedMarks == sum(s.awardedMarks for s in marked.result.stepResults)


def test_mark_with_ai_fallback_on_llm_error():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Solve",
        maxMarks=4,
        studentWork="work",
        studentAnswer="ans",
        hasStudentWork=True,
        solution=QuestionSolution(finalAnswer="2", keyIdea="idea"),
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.side_effect = RuntimeError("boom")
        marked = asyncio.run(mark_with_ai(item))
    assert marked.result.awardedMarks == 0
    assert marked.rendered_prompt is not None
    assert abs(sum(s.maxMarks for s in marked.result.stepResults) - 4) < 0.01
    assert "teacher" in marked.result.overallFeedback.lower()


def test_mark_with_ai_stamps_strategy_from_method_label():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="3",
        questionLabel="Q3",
        question="Find dy/dx given the relation",
        maxMarks=5,
        studentWork="implicit differentiation working",
        studentAnswer="unsimplified dy/dx",
        hasStudentWork=True,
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
    mock_result = _combined(
        method_id="implicit_differentiation",
        method_label="implicit differentiation",
        can_reach=True,
        criteria=criteria,
        step_results=[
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
        awarded=3.5,
        total=5,
        overallFeedback="Good start",
        markingRationale="Stopped before substitution",
        strengths=["Differentiated correctly"],
        improvementFocus="Finish the substitution",
        finalAnswerCorrect=False,
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))

    assert marked.result.awardedMarks == 3.5
    assert marked.result.evidence is not None
    assert marked.result.evidence.cognitive.strategyUsed == "implicit differentiation"
    assert marked.result.evidence.dimensions == []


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
    item = _or_item()
    mock_result = _combined(
        criteria=[
            MarkingCriterion(stepId="s1", order=1, criterion="Solve system", maxMarks=5),
        ],
        step_results=[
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
        awarded=5,
        total=5,
        overallFeedback="Counted alternative (B).",
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = mock_result
        marked = asyncio.run(mark_with_ai(item))

    assert marked.result.awardedMarks == 5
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
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = _combined(awarded=3, total=3)
        marked = asyncio.run(mark_with_ai(item))

    assert marked.rendered_prompt is not None
    assert "HIGHER of the two" not in marked.rendered_prompt
    assert "{internal_choice_rules}" not in marked.rendered_prompt


def test_combined_result_strips_to_ai_marking_result_type():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Solve",
        maxMarks=3,
        studentWork="x=2",
        studentAnswer="x=2",
        hasStudentWork=True,
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = _combined(awarded=3, total=3)
        marked = asyncio.run(mark_with_ai(item))
    assert isinstance(marked.result, AiMarkingResult)
    assert not isinstance(marked.result, CombinedMarkResult)


def test_combined_prompt_diagram_depth_class_level_and_diagram_passthrough():
    diagram_work = (
        "[DIAGRAM q=4]A ray from O through point A, angle marked 140 degrees.[/DIAGRAM]"
    )
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="4",
        questionLabel="Q4",
        question="Draw an angle of 140°",
        maxMarks=2,
        classLevel=7,
        studentWork=diagram_work,
        studentAnswer="140°",
        hasStudentWork=True,
    )
    prompt = build_combined_mark_prompt(
        item,
        student_work=diagram_work,
        student_answer="140°",
    )
    assert "[DIAGRAM]" in prompt
    assert "[/DIAGRAM]" in prompt
    assert "real student working" in prompt
    assert "Do NOT invent points" in prompt or "Do NOT invent" in prompt
    assert "Award depth by mark weight" in prompt
    assert "full marks even when" in prompt
    assert "do NOT deduct for missing steps" in prompt.lower() or "Do NOT deduct for missing steps" in prompt
    assert "Class-level rubric bound" in prompt
    assert "Class 7 (NCERT)" in prompt
    assert diagram_work in prompt
    assert "First complete this method plan (Part A)" in prompt

    unknown = MatchedQuestionAnswer(
        index=0,
        questionNumber="1",
        questionLabel="Q1",
        question="Solve",
        maxMarks=1,
        classLevel=None,
        studentWork="ans",
        studentAnswer="ans",
        hasStudentWork=True,
    )
    unknown_prompt = build_combined_mark_prompt(
        unknown, student_work="ans", student_answer="ans"
    )
    assert "unknown — stay within the question stem" in unknown_prompt
    assert render_class_level_for_prompt(None) == "unknown — stay within the question stem"
    assert render_class_level_for_prompt(7) == "Class 7 (NCERT)"


def test_normalize_mark_ledger_half_marks_scales_awards_and_deducted_status():
    # Inflated rubric: maxes [2,2] awards [2,1] on a 2-mark question → 1.5 not 2.0.
    inflated = AiMarkingResult(
        awardedMarks=3,
        totalMarks=2,
        overallFeedback="ok",
        markingRationale="ok",
        stepResults=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="Setup",
                maxMarks=2,
                awardedMarks=2,
                status="AWARDED",
                evidenceQuote="setup work",
                reason="ok",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="s2",
                order=2,
                criterion="Finish",
                maxMarks=2,
                awardedMarks=1,
                status="PARTIAL",
                evidenceQuote="finish work",
                reason="partial",
                isSatisfied=False,
            ),
        ],
    )
    out = _normalize_mark_ledger(inflated, 2.0)
    assert abs(sum(s.maxMarks for s in out.stepResults) - 2.0) < 1e-9
    assert all(abs(s.maxMarks * 2 - round(s.maxMarks * 2)) < 1e-9 for s in out.stepResults)
    assert all(abs(s.awardedMarks * 2 - round(s.awardedMarks * 2)) < 1e-9 for s in out.stepResults)
    assert abs(out.awardedMarks - 1.5) < 1e-9
    assert out.awardedMarks == sum(s.awardedMarks for s in out.stepResults)

    # Scale-down can zero a step that still has evidence → DEDUCTED (not NOT_ATTEMPTED).
    over = AiMarkingResult(
        awardedMarks=1,
        totalMarks=0.5,
        overallFeedback="ok",
        markingRationale="ok",
        stepResults=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="A",
                maxMarks=0.5,
                awardedMarks=0.5,
                status="AWARDED",
                evidenceQuote="evidence A",
                reason="ok",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="s2",
                order=2,
                criterion="B",
                maxMarks=0.5,
                awardedMarks=0.5,
                status="AWARDED",
                evidenceQuote="evidence B",
                reason="ok",
                isSatisfied=True,
            ),
        ],
    )
    trimmed = _normalize_mark_ledger(over, 0.5)
    assert abs(sum(s.maxMarks for s in trimmed.stepResults) - 0.5) < 1e-9
    assert trimmed.awardedMarks <= 0.5 + 1e-9
    zeroed = [s for s in trimmed.stepResults if s.awardedMarks <= 0]
    assert zeroed, "expected at least one zeroed step after scale-down"
    for step in zeroed:
        assert step.status == "DEDUCTED"
        assert step.evidenceQuote not in {"", "(none)"}


_TRIG_MCQ_STEM = (
    r"If \( x = \cos 30^\circ - \sin 30^\circ \) and "
    r"\( y = \tan 60^\circ - \cot 60^\circ \), then"
    "\n\n(A) \\( x = y \\)\n(B) \\( x > y \\)\n"
    "(C) \\( x < y \\)\n(D) \\( x > 1, y < 1 \\)"
)


def _partial_one_mark_result() -> AiMarkingResult:
    return AiMarkingResult(
        awardedMarks=0.5,
        totalMarks=1.0,
        finalAnswerCorrect=True,
        overallFeedback="Correct option but no working.",
        markingRationale="Deducted for missing working.",
        strengths=["Selected the correct option C."],
        conceptualWeaknesses=[
            ConceptualWeakness(
                area="Presentation / Justification",
                description="No calculations shown.",
                severity="moderate",
                evidence="(none)",
                remediation="Show working.",
            )
        ],
        improvementFocus="Show working",
        stepResults=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="Correct option",
                maxMarks=0.5,
                awardedMarks=0.5,
                status="AWARDED",
                evidenceQuote="C",
                reason="correct",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="s2",
                order=2,
                criterion="Show working",
                maxMarks=0.5,
                awardedMarks=0.0,
                status="NOT_ATTEMPTED",
                evidenceQuote="(none)",
                reason="no working",
                isSatisfied=False,
            ),
        ],
        satisfiedSteps=["Correct option"],
        missingSteps=["Show working"],
    )


def test_one_mark_mcq_correct_option_gets_full_marks_without_working():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="12",
        questionLabel="Q12",
        question=_TRIG_MCQ_STEM,
        maxMarks=1,
        studentAnswer="C",
        hasStudentWork=False,
        solution=QuestionSolution(finalAnswer="(C) \\( x < y \\)", keyIdea="Compare values"),
    )
    out = _apply_correct_one_mark_mcq_full_award(_partial_one_mark_result(), item)
    assert out.awardedMarks == 1.0
    assert out.totalMarks == 1.0
    assert out.finalAnswerCorrect is True
    assert out.conceptualWeaknesses == []
    assert len(out.stepResults) == 1
    assert out.stepResults[0].awardedMarks == 1.0
    assert out.stepResults[0].status == "AWARDED"


def test_one_mark_mcq_wrong_option_is_not_overridden():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="12",
        questionLabel="Q12",
        question=_TRIG_MCQ_STEM,
        maxMarks=1,
        studentAnswer="A",
        hasStudentWork=False,
        solution=QuestionSolution(finalAnswer="(C) \\( x < y \\)"),
    )
    original = _partial_one_mark_result()
    out = _apply_correct_one_mark_mcq_full_award(original, item)
    assert out.awardedMarks == 0.5


def test_two_mark_mcq_correct_option_is_not_overridden():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="12",
        questionLabel="Q12",
        question=_TRIG_MCQ_STEM,
        maxMarks=2,
        studentAnswer="C",
        hasStudentWork=False,
        solution=QuestionSolution(finalAnswer="(C) \\( x < y \\)"),
    )
    result = AiMarkingResult(
        awardedMarks=1.0,
        totalMarks=2.0,
        finalAnswerCorrect=True,
        overallFeedback="Need working",
        markingRationale="partial",
        strengths=[],
        conceptualWeaknesses=[],
        improvementFocus="",
        stepResults=[],
    )
    out = _apply_correct_one_mark_mcq_full_award(result, item)
    assert out.awardedMarks == 1.0


def test_mark_with_ai_applies_one_mark_mcq_full_award_after_llm():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="12",
        questionLabel="Q12",
        question=_TRIG_MCQ_STEM,
        maxMarks=1,
        studentAnswer="C",
        hasStudentWork=False,
        solution=QuestionSolution(finalAnswer="(C) \\( x < y \\)"),
    )
    combined = _combined(
        awarded=0.5,
        total=1.0,
        criteria=[
            MarkingCriterion(stepId="s1", order=1, criterion="Correct option", maxMarks=0.5),
            MarkingCriterion(stepId="s2", order=2, criterion="Show working", maxMarks=0.5),
        ],
        step_results=[
            MarkingStepResult(
                stepId="s1",
                order=1,
                criterion="Correct option",
                maxMarks=0.5,
                awardedMarks=0.5,
                status="AWARDED",
                evidenceQuote="C",
                reason="ok",
                isSatisfied=True,
            ),
            MarkingStepResult(
                stepId="s2",
                order=2,
                criterion="Show working",
                maxMarks=0.5,
                awardedMarks=0.0,
                status="NOT_ATTEMPTED",
                evidenceQuote="(none)",
                reason="none",
                isSatisfied=False,
            ),
        ],
        finalAnswerCorrect=True,
        overallFeedback="Correct but no working",
    )
    with patch("app.ai_marking.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = combined
        marked = asyncio.run(mark_with_ai(item))
    assert marked.result.awardedMarks == 1.0
    assert marked.result.finalAnswerCorrect is True
    assert "correct option" in marked.result.overallFeedback.lower()


def test_combined_mark_prompt_uses_physics_examiner_for_physics_subject():
    item = MatchedQuestionAnswer(
        index=0,
        questionNumber="29",
        questionLabel="Q29",
        question="A charge q is placed at the origin.",
        maxMarks=3,
        subject="physics",
        studentWork="F = k q1 q2 / r^2",
        studentAnswer="F = k q1 q2 / r^2",
        hasStudentWork=True,
    )
    prompt = build_combined_mark_prompt(
        item,
        student_work=item.studentWork or "",
        student_answer=item.studentAnswer or "",
    )
    assert "physics examiner" in prompt
    assert "mathematics examiner" not in prompt
    assert "kirchhoff_loop" in prompt
    assert "Do not mark this as if it were a mathematics paper" in prompt

    math_item = item.model_copy(update={"subject": None})
    math_prompt = build_combined_mark_prompt(
        math_item,
        student_work=math_item.studentWork or "",
        student_answer=math_item.studentAnswer or "",
    )
    assert "mathematics examiner" in math_prompt
    assert "physics examiner" not in math_prompt
