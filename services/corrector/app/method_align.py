"""Phase 1 of method-aligned marking: classify student method and build rubric.

Uses the student's reasoning path (not the publish-time model-solution steps) to
decide whether the method can reach the correct answer, then builds either a
full method-aligned solution + criteria or a thin limited-credit plan.
"""

from __future__ import annotations

from typing import NamedTuple

from app.llm import structured
from app.schemas import (
    MarkingCriterion,
    MethodAlignmentResult,
    QuestionSolution,
    SolutionStep,
)
from app.trace import trace_label
from app.utils import format_prompt_template

METHOD_ALIGN_PROMPT = """You are an expert CBSE/NCERT mathematics examiner preparing a marking plan.

Your job is NOT to mark yet. You must:
1. Classify the method the student is using from their work.
2. Decide whether that method can reach the official correct final answer.
3. Build a marking rubric that follows the student's method (when valid).

Return JSON only matching this schema:
{{
  "methodId": "<short snake_case id e.g. implicit_differentiation>",
  "methodLabel": "<short human label e.g. implicit differentiation>",
  "canReachCorrectAnswer": <true|false>,
  "validityReason": "<one short sentence explaining the validity decision>",
  "alignedSolution": {{
    "steps": [
      {{"id": "s1", "text": "one clear correct working step in this method"}},
      {{"id": "s2", "text": "..."}}
    ],
    "finalAnswer": "<correct final answer using this method, or empty if invalid>",
    "keyIdea": "<single key idea of this method path, or empty if invalid>"
  }},
  "criteria": [
    {{
      "stepId": "s1",
      "order": 1,
      "criterion": "<what this mark is for — aligned to the student's method>",
      "maxMarks": <number>
    }}
  ]
}}

Method classification rules:
- Infer the method ONLY from the student work. Do not invent a preferred CBSE path.
- Use a clear methodId / methodLabel even if the work is incomplete.
- If the work is too thin to identify a method, use methodId "unclear" and treat reachability carefully.

Validity (canReachCorrectAnswer):
- true only when the student's chosen approach, if completed correctly, can produce the official correct final answer below.
- false for dead-end methods, wrong theorems, or approaches that cannot reach that answer.
- Use the official final answer / key idea as the correctness TARGET only — never force the official step order as the method.

When canReachCorrectAnswer is true:
- Write a COMPLETE correct solution in alignedSolution that uses the SAME reasoning graph / method the student used.
- Do NOT copy an official step order if the student used a different valid method.
- Split the {max_marks} marks into criteria that match those aligned solution steps (1–N criteria).
- Sum of criteria[].maxMarks MUST equal {max_marks}.
- criterion labels must describe mark-bearing parts of THIS method (not a rival method).

When canReachCorrectAnswer is false:
- Leave alignedSolution.steps empty (or omit meaningful working).
- Set alignedSolution.finalAnswer and keyIdea to empty strings.
- Emit a THIN criteria plan only: little credit for local technique attempt, most marks on reaching the correct final answer / required outcome.
- Sum of criteria[].maxMarks MUST still equal {max_marks}.
- Do NOT invent a full parallel marking scheme from an official preferred method the student did not use.

Other rules:
- criteria stepIds should be s1, s2, s3 ... in order.
- Use simple English in criterion labels and validityReason.
- Math in LaTeX with \\( ... \\) or \\[ ... \\] when needed.

Question ({question_number}, max {max_marks} marks):
{question}

Official correct answer (target only — do NOT force this method or step order):
{official_answer_key}

Student work:
{student_work}

Student final answer:
{student_answer}
"""


class AlignWithPrompt(NamedTuple):
    result: MethodAlignmentResult
    rendered_prompt: str


def render_official_answer_key(solution: QuestionSolution | None) -> str:
    """Render publish-time solution as answer target only — omit working steps."""
    if solution is None:
        return (
            "(none provided — decide the correct final answer yourself from the question; "
            "still do not invent a preferred method unrelated to the student work)"
        )
    lines: list[str] = []
    final = (solution.finalAnswer or "").strip()
    idea = (solution.keyIdea or "").strip()
    if final:
        lines.append(f"Final answer: {final}")
    if idea:
        lines.append(f"Key idea: {idea}")
    if not lines:
        return (
            "(official working steps omitted — do not force any preferred method; "
            "derive the correct final answer yourself if needed)"
        )
    lines.append(
        "(Official worked steps are intentionally omitted. "
        "Do not copy or force any preferred step order.)"
    )
    return "\n".join(lines)


def _scale_criteria(criteria: list[MarkingCriterion], max_marks: float) -> list[MarkingCriterion]:
    if not criteria:
        return [
            MarkingCriterion(
                stepId="s1",
                order=1,
                criterion="Question attempt / final answer",
                maxMarks=max_marks,
            )
        ]
    normalized: list[MarkingCriterion] = []
    for index, item in enumerate(criteria, start=1):
        normalized.append(
            MarkingCriterion(
                stepId=(item.stepId or f"s{index}").strip() or f"s{index}",
                order=item.order or index,
                criterion=(item.criterion or f"Step {index}").strip() or f"Step {index}",
                maxMarks=max(0.0, float(item.maxMarks)),
            )
        )
    total = sum(c.maxMarks for c in normalized)
    if total <= 0:
        share = round(max_marks / len(normalized), 2)
        scaled = [
            MarkingCriterion(
                stepId=c.stepId,
                order=c.order,
                criterion=c.criterion,
                maxMarks=share,
            )
            for c in normalized
        ]
        drift = round(max_marks - sum(c.maxMarks for c in scaled), 2)
        if scaled and abs(drift) >= 0.01:
            last = scaled[-1]
            scaled[-1] = MarkingCriterion(
                stepId=last.stepId,
                order=last.order,
                criterion=last.criterion,
                maxMarks=max(0.0, last.maxMarks + drift),
            )
        return scaled
    if abs(total - max_marks) <= 0.01:
        return normalized
    scale = max_marks / total
    scaled = [
        MarkingCriterion(
            stepId=c.stepId,
            order=c.order,
            criterion=c.criterion,
            maxMarks=round(c.maxMarks * scale, 2),
        )
        for c in normalized
    ]
    drift = round(max_marks - sum(c.maxMarks for c in scaled), 2)
    if scaled and abs(drift) >= 0.01:
        last = scaled[-1]
        scaled[-1] = MarkingCriterion(
            stepId=last.stepId,
            order=last.order,
            criterion=last.criterion,
            maxMarks=max(0.0, last.maxMarks + drift),
        )
    return scaled


def _normalize_alignment(result: MethodAlignmentResult, max_marks: float) -> MethodAlignmentResult:
    method_id = (result.methodId or "unknown").strip() or "unknown"
    method_label = (result.methodLabel or method_id).strip() or method_id
    aligned = result.alignedSolution or QuestionSolution()
    if not result.canReachCorrectAnswer:
        aligned = QuestionSolution(
            steps=[],
            finalAnswer="",
            keyIdea="",
        )
    else:
        steps = [
            SolutionStep(id=step.id, text=step.text)
            for step in (aligned.steps or [])
            if isinstance(step.id, str) and isinstance(step.text, str) and step.text.strip()
        ]
        aligned = QuestionSolution(
            steps=steps,
            finalAnswer=(aligned.finalAnswer or "").strip(),
            keyIdea=(aligned.keyIdea or "").strip(),
        )
    criteria = _scale_criteria(list(result.criteria or []), float(max_marks))
    return MethodAlignmentResult(
        methodId=method_id,
        methodLabel=method_label,
        canReachCorrectAnswer=bool(result.canReachCorrectAnswer),
        validityReason=(result.validityReason or "").strip(),
        alignedSolution=aligned,
        criteria=criteria,
    )


def fallback_alignment(*, max_marks: float, has_official_answer: bool) -> MethodAlignmentResult:
    """Deterministic thin plan when alignment fails or returns unusable criteria."""
    technique = round(min(1.0, max_marks * 0.3), 2) if max_marks > 0 else 0.0
    final = round(max_marks - technique, 2)
    if technique <= 0 and max_marks > 0:
        final = max_marks
    criteria = [
        MarkingCriterion(
            stepId="s1",
            order=1,
            criterion="Local technique attempt",
            maxMarks=technique if technique > 0 else max_marks,
        ),
    ]
    if technique > 0 and final > 0:
        criteria.append(
            MarkingCriterion(
                stepId="s2",
                order=2,
                criterion="Correct final answer / required outcome",
                maxMarks=final,
            )
        )
    reason = (
        "Alignment fallback: could not build a method-specific plan."
        if has_official_answer
        else "Alignment fallback: no official answer and alignment failed."
    )
    return MethodAlignmentResult(
        methodId="unknown",
        methodLabel="unknown",
        canReachCorrectAnswer=False,
        validityReason=reason,
        alignedSolution=QuestionSolution(),
        criteria=_scale_criteria(criteria, float(max_marks)),
    )


async def align_method(
    *,
    question_number: str,
    question: str,
    max_marks: float,
    student_work: str,
    student_answer: str,
    official_solution: QuestionSolution | None,
) -> AlignWithPrompt:
    prompt = format_prompt_template(
        METHOD_ALIGN_PROMPT,
        max_marks=max_marks,
        question_number=question_number,
        question=question,
        official_answer_key=render_official_answer_key(official_solution),
        student_work=student_work or "(none extracted)",
        student_answer=student_answer or "(none extracted)",
    )
    try:
        with trace_label(f"align_q{question_number}"):
            raw = await structured(prompt, MethodAlignmentResult)
        result = _normalize_alignment(raw, float(max_marks))
        if not result.criteria:
            result = fallback_alignment(
                max_marks=float(max_marks),
                has_official_answer=bool(
                    official_solution
                    and (
                        (official_solution.finalAnswer or "").strip()
                        or (official_solution.keyIdea or "").strip()
                    )
                ),
            )
    except Exception:
        result = fallback_alignment(
            max_marks=float(max_marks),
            has_official_answer=bool(
                official_solution
                and (
                    (official_solution.finalAnswer or "").strip()
                    or (official_solution.keyIdea or "").strip()
                )
            ),
        )
    return AlignWithPrompt(result=result, rendered_prompt=prompt)


def render_criteria_for_prompt(criteria: list[MarkingCriterion]) -> str:
    lines = []
    for item in criteria:
        lines.append(
            f"{item.stepId} (order {item.order}, max {item.maxMarks}): {item.criterion}"
        )
    return "\n".join(lines) if lines else "(no criteria)"
