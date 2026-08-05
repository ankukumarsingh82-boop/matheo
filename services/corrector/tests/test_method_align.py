"""Tests for method-plan helpers (prompt text + fallback) used by combined marking."""

from app.method_align import (
    METHOD_ALIGN_PROMPT,
    _normalize_alignment,
    _scale_criteria,
    fallback_alignment,
    render_criteria_for_prompt,
    render_official_answer_key,
    round_half,
    round_half_preserving_sum,
)
from app.schemas import (
    MarkingCriterion,
    MethodAlignmentResult,
    QuestionSolution,
    SolutionStep,
)
from app.utils import format_prompt_template


def test_render_official_answer_key_omits_steps():
    text = render_official_answer_key(
        QuestionSolution(
            steps=[
                SolutionStep(id="s1", text="Square both sides."),
                SolutionStep(id="s2", text="Factor."),
            ],
            finalAnswer="-1/(1+x)^2",
            keyIdea="Square first then differentiate.",
        )
    )
    assert "Final answer: -1/(1+x)^2" in text
    assert "Key idea: Square first then differentiate." in text
    assert "Square both sides" not in text
    assert "Factor." not in text
    assert "intentionally omitted" in text.lower() or "do not force" in text.lower()


def test_render_official_answer_key_none():
    text = render_official_answer_key(None)
    assert "none provided" in text.lower()
    assert "do not invent a preferred method" in text.lower()


def test_render_official_answer_key_empty_answer_still_omits_steps():
    text = render_official_answer_key(
        QuestionSolution(steps=[SolutionStep(id="s1", text="Secret preferred method.")])
    )
    assert "Secret preferred method" not in text
    assert "omitted" in text.lower()


def test_method_align_prompt_forbids_forcing_official_method():
    rendered = format_prompt_template(
        METHOD_ALIGN_PROMPT,
        max_marks=5,
        question_number="3",
        question="Find dy/dx",
        official_answer_key="Final answer: -1/(1+x)^2\n(Official worked steps are intentionally omitted.)",
        student_work="implicit differentiation ...",
        student_answer="unsimplified",
        class_level="Class 12 (NCERT)",
    )
    assert "Official correct answer (target only" in rendered
    assert "Do NOT force this method" in rendered or "do not force" in rendered.lower()
    assert "never force the official step order" in rendered.lower()
    assert "SAME reasoning graph" in rendered or "same reasoning graph" in rendered.lower()
    assert "{official_answer_key}" not in rendered
    assert "{class_level}" not in rendered
    assert "Class 12 (NCERT)" in rendered


def test_method_align_prompt_has_diagram_depth_and_half_mark_rules():
    assert "[DIAGRAM]" in METHOD_ALIGN_PROMPT
    assert "[/DIAGRAM]" in METHOD_ALIGN_PROMPT
    assert "real student working" in METHOD_ALIGN_PROMPT
    assert "Do NOT invent points" in METHOD_ALIGN_PROMPT
    assert "multiple of 0.5" in METHOD_ALIGN_PROMPT
    assert "Criteria granularity by mark weight" in METHOD_ALIGN_PROMPT
    assert "Student-work depth expected by mark weight" in METHOD_ALIGN_PROMPT
    assert "Class-level rubric bound" in METHOD_ALIGN_PROMPT
    assert "{class_level}" in METHOD_ALIGN_PROMPT


def test_round_half_preserving_sum_and_scale_criteria_proportional():
    assert round_half(1.24) == 1.0
    assert round_half(1.25) == 1.0 or round_half(1.25) == 1.5  # banker's or half-up
    fixed = round_half_preserving_sum([1.2, 1.7, 2.1], 5.0)
    assert abs(sum(fixed) - 5.0) < 1e-9
    assert all(abs(v * 2 - round(v * 2)) < 1e-9 for v in fixed)

    # Bug fix: proportional pre-scale keeps both criteria non-zero.
    scaled = _scale_criteria(
        [
            MarkingCriterion(stepId="s1", order=1, criterion="A", maxMarks=9),
            MarkingCriterion(stepId="s2", order=2, criterion="B", maxMarks=1),
        ],
        4.0,
    )
    assert abs(sum(c.maxMarks for c in scaled) - 4.0) < 1e-9
    assert all(c.maxMarks > 0 for c in scaled)
    assert all(abs(c.maxMarks * 2 - round(c.maxMarks * 2)) < 1e-9 for c in scaled)


def test_normalize_alignment_scales_criteria_and_clears_invalid_solution():
    valid = MethodAlignmentResult(
        methodId="implicit_differentiation",
        methodLabel="implicit differentiation",
        canReachCorrectAnswer=True,
        validityReason="Valid",
        alignedSolution=QuestionSolution(
            steps=[SolutionStep(id="s1", text="Diff.")],
            finalAnswer="ans",
            keyIdea="idea",
        ),
        criteria=[
            MarkingCriterion(stepId="s1", order=1, criterion="A", maxMarks=2),
            MarkingCriterion(stepId="s2", order=2, criterion="B", maxMarks=2),
        ],
    )
    out = _normalize_alignment(valid, 5.0)
    assert out.canReachCorrectAnswer is True
    assert sum(c.maxMarks for c in out.criteria) == 5

    invalid = MethodAlignmentResult(
        methodId="bad",
        methodLabel="bad method",
        canReachCorrectAnswer=False,
        validityReason="Cannot reach",
        alignedSolution=QuestionSolution(
            steps=[SolutionStep(id="s1", text="should clear")],
            finalAnswer="x",
            keyIdea="y",
        ),
        criteria=[
            MarkingCriterion(stepId="s1", order=1, criterion="Local technique attempt", maxMarks=1),
            MarkingCriterion(
                stepId="s2",
                order=2,
                criterion="Correct final answer / required outcome",
                maxMarks=3,
            ),
        ],
    )
    cleared = _normalize_alignment(invalid, 4.0)
    assert cleared.canReachCorrectAnswer is False
    assert cleared.alignedSolution.steps == []
    assert cleared.alignedSolution.finalAnswer == ""
    assert len(cleared.criteria) == 2


def test_fallback_alignment_sums_to_max():
    plan = fallback_alignment(max_marks=5, has_official_answer=True)
    assert abs(sum(c.maxMarks for c in plan.criteria) - 5) < 0.01
    assert plan.canReachCorrectAnswer is False
    assert plan.criteria[0].maxMarks == 0.5
    assert all(abs(c.maxMarks * 2 - round(c.maxMarks * 2)) < 1e-9 for c in plan.criteria)


def test_render_criteria_for_prompt():
    text = render_criteria_for_prompt(
        [
            MarkingCriterion(stepId="s1", order=1, criterion="Diff", maxMarks=2),
            MarkingCriterion(stepId="s2", order=2, criterion="Simplify", maxMarks=3),
        ]
    )
    assert "s1 (order 1, max 2.0): Diff" in text
    assert "s2 (order 2, max 3.0): Simplify" in text
