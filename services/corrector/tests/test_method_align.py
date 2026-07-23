"""Tests for method alignment (Phase 1) prompt rendering and normalization."""

import asyncio
from unittest.mock import AsyncMock, patch

from app.method_align import (
    METHOD_ALIGN_PROMPT,
    align_method,
    fallback_alignment,
    render_criteria_for_prompt,
    render_official_answer_key,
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
    )
    assert "Official correct answer (target only" in rendered
    assert "Do NOT force this method" in rendered or "do not force" in rendered.lower()
    assert "never force the official step order" in rendered.lower()
    assert "SAME reasoning graph" in rendered or "same reasoning graph" in rendered.lower()
    assert "{official_answer_key}" not in rendered


def test_align_method_normalizes_and_scales_criteria():
    raw = MethodAlignmentResult(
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
    with patch("app.method_align.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = raw
        out = asyncio.run(
            align_method(
                question_number="3",
                question="Find dy/dx",
                max_marks=5,
                student_work="work",
                student_answer="ans",
                official_solution=QuestionSolution(
                    steps=[SolutionStep(id="s1", text="Square first")],
                    finalAnswer="-1/(1+x)^2",
                    keyIdea="square",
                ),
            )
        )
    assert out.result.canReachCorrectAnswer is True
    assert sum(c.maxMarks for c in out.result.criteria) == 5
    assert "Square first" not in out.rendered_prompt
    assert "Final answer: -1/(1+x)^2" in out.rendered_prompt


def test_align_method_clears_solution_when_invalid():
    raw = MethodAlignmentResult(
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
    with patch("app.method_align.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.return_value = raw
        out = asyncio.run(
            align_method(
                question_number="1",
                question="Prove",
                max_marks=4,
                student_work="wrong",
                student_answer="?",
                official_solution=None,
            )
        )
    assert out.result.canReachCorrectAnswer is False
    assert out.result.alignedSolution.steps == []
    assert out.result.alignedSolution.finalAnswer == ""
    assert len(out.result.criteria) == 2


def test_align_method_falls_back_on_llm_error():
    with patch("app.method_align.structured", new_callable=AsyncMock) as mock_structured:
        mock_structured.side_effect = RuntimeError("boom")
        out = asyncio.run(
            align_method(
                question_number="1",
                question="Solve",
                max_marks=4,
                student_work="work",
                student_answer="ans",
                official_solution=QuestionSolution(finalAnswer="2", keyIdea="idea"),
            )
        )
    assert out.result.canReachCorrectAnswer is False
    assert out.result.methodId == "unknown"
    assert abs(sum(c.maxMarks for c in out.result.criteria) - 4) < 0.01


def test_fallback_alignment_sums_to_max():
    plan = fallback_alignment(max_marks=5, has_official_answer=True)
    assert abs(sum(c.maxMarks for c in plan.criteria) - 5) < 0.01
    assert plan.canReachCorrectAnswer is False


def test_render_criteria_for_prompt():
    text = render_criteria_for_prompt(
        [
            MarkingCriterion(stepId="s1", order=1, criterion="Diff", maxMarks=2),
            MarkingCriterion(stepId="s2", order=2, criterion="Simplify", maxMarks=3),
        ]
    )
    assert "s1 (order 1, max 2.0): Diff" in text
    assert "s2 (order 2, max 3.0): Simplify" in text
