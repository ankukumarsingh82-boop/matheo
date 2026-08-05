"""Method-plan helpers and prompt text for combined single-pass marking.

The separate align_method LLM call was removed — Part A of the combined prompt
in ai_marking.py reuses METHOD_ALIGN_PROMPT. Helpers here remain for official
answer-key rendering, fallback thin rubrics, and tests.
"""

from __future__ import annotations

from app.schemas import (
    MarkingCriterion,
    MethodAlignmentResult,
    QuestionSolution,
    SolutionStep,
)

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

Diagram / figure handling:
- Student work may include [DIAGRAM]…[/DIAGRAM] blocks (our OCR format; optionally with q=N)
  describing a figure the student drew. Clear untagged diagram narration counts too.
  Treat that description as real student working, not commentary or noise.
- Prefer concrete labeled facts in the description (angles like 150°, segment names like LM,
  named points). Use stem figures / attached reference images when present to understand the question.
- If the question requires a construction, graph, labeled figure, or angle drawing, use the
  diagram description to classify the method and to decide canReachCorrectAnswer.
- For such questions, allocate criteria to the required figure elements (labels, measures,
  segments) — the diagram may be the whole attempt; do not require algebra if the stem does not.
  Construction / draw / name-from-figure questions MUST include figure-related criteria.
- Only create a dedicated diagram/figure criterion when the mark scheme would reasonably
  allocate marks to it. Do not invent a diagram criterion for pure algebra questions.
- Do NOT invent points, angles, or measurements absent from the diagram description or
  adjacent student labels.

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

Mark granularity rule (STRICT):
- Every criterion's maxMarks MUST be a positive multiple of 0.5 (0.5, 1, 1.5, 2, 2.5, ...).
  NEVER use values like 0.25, 0.33, 0.75, 1.2, or any other non-half value.
- criteria[].maxMarks MUST sum EXACTLY to {max_marks}.
- If {max_marks} does not divide evenly across the natural steps, give the larger half-mark share
  to the more significant step — do not invent a fractional value smaller than 0.5 to make it fit.

Criteria granularity by mark weight (IMPORTANT):
- 1 mark: usually ONE criterion for the full mark. Use a second only for a genuine half-mark split
  (e.g. "correct method" 0.5 + "correct final answer" 0.5).
- 2 marks: 1–3 criteria.
- 3 marks: 2–4 criteria.
- 4 marks: 2–5 criteria.
- 5+ marks: up to one criterion per meaningful step in the student's method.
- In all cases, never create more criteria than there are half-marks available
  (criteria count must be ≤ {max_marks} × 2), and never split a single conceptual step into
  multiple criteria just to hit a target count.

Student-work depth expected by mark weight (use when designing criteria):
- 1 mark: design criteria so a correct final answer / required response can earn full marks.
  Do NOT require multi-step working, a full derivation, or a long alignedSolution path for the student.
  Prefer a single criterion (or at most a genuine 0.5+0.5 split).
- 2 marks: full marks need a correct final answer PLUS at least one correct supporting step
  (or a correct labeled diagram element when the question is figure-based). Design 1–3 criteria
  that encode that — not a full textbook solution.
- 3–4 marks: expect several correct method steps matching the student's approach; criteria should
  cover those steps, not an unrelated preferred method.
- 5+ marks: expect a substantially complete method with clear progression; criteria may track
  each meaningful step, still capped by half-mark count.
- Never punish a 1-mark attempt for lacking working that a higher-mark question would need.
- alignedSolution for 1-mark questions may be short (often just the correct final answer / key idea).

Class-level rubric bound (STRICT):
- Student class level for this homework: {class_level}.
- Build and apply criteria / alignedSolution using ONLY methods, theorems, and vocabulary
  appropriate for that NCERT class (and earlier classes). Never require a later-class concept
  as a mark-bearing criterion or as the only acceptable method.
- Prefer the student's class-valid method when it can reach the correct answer.
- If the official answer key implies a later-class method, keep the final-answer target but
  rewrite the marking path in class-appropriate terms — do not deduct for not using the
  advanced tool.
- If the student used a later-class method correctly on their own, you may award credit for
  a correct result; still do not require classmates to use that method.
- When class level is unknown: do not introduce tools beyond what the question stem itself
  clearly requires.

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


def round_half(x: float) -> float:
    """Round a single value to the nearest 0.5."""
    return round(x * 2) / 2


def round_half_preserving_sum(values: list[float], target_sum: float) -> list[float]:
    """Round each value to the nearest 0.5, then redistribute in 0.5-mark steps so the
    list sums EXACTLY to target_sum.

    target_sum is assumed to be a multiple of 0.5 (standard for CBSE/NCERT). Non-half
    targets are rounded with round_half first so the residual is always fixable.
    Never returns negative values.

    Distribution rule: when marks must be added back, give them to the entries that were
    rounded down the most (largest positive residual); when marks must be removed, take
    them from the entries that were rounded up the most, never dropping below 0.
    """
    if not values:
        return values
    target_sum = round_half(float(target_sum))
    if len(values) == 1:
        return [max(0.0, target_sum)]

    rounded = [max(0.0, round(v * 2) / 2) for v in values]
    diff = target_sum - sum(rounded)
    steps = int(round(diff / 0.5))

    if steps == 0:
        return rounded

    idx = list(range(len(values)))
    if steps > 0:
        order = sorted(idx, key=lambda i: values[i] - rounded[i], reverse=True)
        for i in range(steps):
            rounded[order[i % len(order)]] += 0.5
    else:
        order = sorted(idx, key=lambda i: rounded[i] - values[i], reverse=True)
        remaining = -steps
        guard = 0
        oi = 0
        while remaining > 0 and guard < 200:
            j = order[oi % len(order)]
            if rounded[j] >= 0.5:
                rounded[j] -= 0.5
                remaining -= 1
            oi += 1
            guard += 1
    return rounded


def _scale_criteria(criteria: list[MarkingCriterion], max_marks: float) -> list[MarkingCriterion]:
    """Normalize criteria maxMarks to half-mark multiples that sum exactly to max_marks.

    Proportional pre-scale first (so relative weights survive), then
    round_half_preserving_sum — avoids erasing small criteria when the model
    overshoots the mark total.
    """
    max_marks = round_half(float(max_marks))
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
        raw_values = [1.0] * len(normalized)
    elif abs(total - max_marks) > 0.01:
        scale = max_marks / total
        raw_values = [c.maxMarks * scale for c in normalized]
    else:
        raw_values = [c.maxMarks for c in normalized]
    fixed = round_half_preserving_sum(raw_values, max_marks)
    return [
        MarkingCriterion(
            stepId=c.stepId,
            order=c.order,
            criterion=c.criterion,
            maxMarks=fixed[i],
        )
        for i, c in enumerate(normalized)
    ]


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
    """Deterministic thin plan when alignment fails or returns unusable criteria.

    Always half-mark clean: for max_marks >= 1 this splits into a 0.5-mark
    "local technique" criterion plus a final-answer criterion for the remainder;
    for max_marks < 1 (or exactly 0.5) it is a single criterion.
    """
    max_marks = float(max_marks)
    if max_marks >= 1.0:
        technique = 0.5
        final = round_half(max_marks - technique)
    else:
        technique = 0.0
        final = max_marks

    if technique > 0 and final > 0:
        criteria = [
            MarkingCriterion(
                stepId="s1",
                order=1,
                criterion="Local technique attempt",
                maxMarks=technique,
            ),
            MarkingCriterion(
                stepId="s2",
                order=2,
                criterion="Correct final answer / required outcome",
                maxMarks=final,
            ),
        ]
    else:
        criteria = [
            MarkingCriterion(
                stepId="s1",
                order=1,
                criterion="Local technique attempt",
                maxMarks=max_marks,
            ),
        ]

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
        criteria=_scale_criteria(criteria, max_marks),
    )


def render_criteria_for_prompt(criteria: list[MarkingCriterion]) -> str:
    lines = []
    for item in criteria:
        lines.append(
            f"{item.stepId} (order {item.order}, max {item.maxMarks}): {item.criterion}"
        )
    return "\n".join(lines) if lines else "(no criteria)"
