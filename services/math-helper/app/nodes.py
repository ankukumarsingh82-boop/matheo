from pydantic import BaseModel
from typing import Any, List
from llm import structured
from deterministic_check import compare_answers, deterministic_check, normalize
from curriculum_data import load_ncert_data, retrieve_context
from marking import evaluate_student_work
from marking_scheme import retrieve_marking_scheme_context
from student_store import get_student_profile, record_attempt


class Classification(BaseModel):
    classLevel: int
    chapter: str
    topic: str
    chapterCode: str | None = None
    topicCode: str | None = None
    concepts: List[str]
    conceptCodes: List[str | None] = []


class SolutionDraft(BaseModel):
    answer: str
    steps: List[str]
    explanation: str


class HintDraft(BaseModel):
    learningFocus: str
    hints: List[str]


class AiVerification(BaseModel):
    isVerified: bool
    issues: List[str]
    confidence: float
    correctedAnswer: str | None = None


class AnswerEquivalence(BaseModel):
    isEquivalent: bool
    reason: str


class GeneratedRubricStep(BaseModel):
    order: int
    description: str
    marks: float
    acceptableAnswers: List[str] = []


class GeneratedMarkingScheme(BaseModel):
    questionPattern: str
    expectedAnswer: str
    totalMarks: float
    steps: List[GeneratedRubricStep]
    commonMistakes: List[str] = []


LATEX_OUTPUT_RULES = r"""
LaTeX formatting rules for all student-facing math text:
- Write mathematical expressions, equations, formulas, units attached to quantities, intervals, sets, and final answers in LaTeX.
- Use \( ... \) for inline math and \[ ... \] for displayed multi-line or important equations.
- Do not use raw $...$ or $$...$$ delimiters.
- Keep JSON valid: LaTeX must stay inside normal JSON string values, with no markdown code fences.
- Plain explanatory words may remain normal text; only mathematical notation needs LaTeX delimiters.
""".strip()


async def classify(state):
    prompt = f"""
Classify this India NCERT/CBSE Class 7-12 maths question.

Return JSON only:
Example format:
{{
  "classLevel": 9,
  "chapter": "Polynomials",
  "topic": "Remainder Theorem",
  "chapterCode": "NCERT-MATH-9-POLYNOMIALS",
  "topicCode": "NCERT-MATH-9-POLYNOMIALS-REMAINDER-THEOREM",
  "concepts": ["Polynomial substitution", "Remainder theorem"],
  "conceptCodes": ["NCERT-MATH-9-POLYNOMIAL-EVALUATION", "NCERT-MATH-9-REMAINDER-THEOREM"]
}}

If you are not confident about a code, return null for that code instead of inventing it.

Given classLevel: {state.get("classLevel")}
Question: {state["question"]}
"""
    result = await structured(prompt, Classification)

    if state.get("classLevel"):
        result.classLevel = state["classLevel"]

    result.conceptCodes = [code for code in result.conceptCodes if code]

    return {"detected": result.model_dump()}


async def retrieve_curriculum(state):
    detected = state["detected"]
    context = retrieve_context(
        question=state["question"],
        class_level=detected.get("classLevel"),
        detected=detected,
    )
    return {"curriculumContext": context}


async def retrieve_marking_scheme(state):
    context = await retrieve_marking_scheme_context(
        question=state["question"],
        detected=state.get("detected", {}),
    )
    generated = await _generate_marking_scheme(state, context)
    if generated:
        return {"markingSchemeContext": generated}
    return {"markingSchemeContext": context}


async def retrieve_student_profile(state):
    if state.get("studentProfile") is not None:
        return {"studentProfile": state["studentProfile"]}
    return {"studentProfile": get_student_profile(state.get("userId"))}


def should_personalize(state):
    profile = state.get("studentProfile", {})
    if profile.get("weakConcepts") or profile.get("frequentUnits") or profile.get("recentWrongNotes"):
        return "personalize_learning"
    return "solve"


async def personalize_learning(state):
    profile = state.get("studentProfile", {})
    context = state.get("curriculumContext", {})
    current_codes = {c.get("conceptCode") for c in context.get("concepts", []) if c.get("conceptCode")}
    weak_matches = [
        c for c in profile.get("weakConcepts", [])
        if c.get("conceptCode") in current_codes
    ]
    weak_source = weak_matches or profile.get("weakConcepts", [])[:2]
    frequent_units = profile.get("frequentUnits", [])[:2]
    recent_wrong = profile.get("recentWrongNotes", [])[-2:]

    focus_parts = []
    if weak_source:
        labels = [_concept_label(c.get("conceptCode")) for c in weak_source if c.get("conceptCode")]
        focus_parts.append(f"Reinforce weak concepts: {', '.join(labels)}")
    if frequent_units:
        labels = [u.get("unit") for u in frequent_units if u.get("unit")]
        focus_parts.append(f"Connect with frequently studied units: {', '.join(labels)}")
    if recent_wrong:
        focus_parts.append("Use extra care around mistakes similar to the student's recent wrong notes.")

    return {
        "personalizedContext": {
            "hasProfile": True,
            "weakConcepts": weak_source,
            "frequentUnits": frequent_units,
            "recentWrongNotes": recent_wrong,
            "teachingFocus": " ".join(focus_parts),
        }
    }


async def solve(state):
    detected = state["detected"]
    context = state.get("curriculumContext", {})
    marking_context = state.get("markingSchemeContext", {})
    student_profile = state.get("studentProfile", {})
    personalized_context = state.get("personalizedContext", {})
    matched_problem = context.get("matchedProblem")

    if (
        matched_problem
        and matched_problem.get("solution")
        and not personalized_context.get("hasProfile")
        and not marking_context.get("selected")
    ):
        solution = matched_problem["solution"]
        return {
            "solutionDraft": {
                "answer": solution.get("finalAnswer") or matched_problem.get("answer"),
                "steps": solution.get("steps", []),
                "explanation": solution.get("explanation", ""),
            }
        }

    marking_scheme = marking_context.get("selected")

    prompt = f"""
Solve this maths problem for a Class {detected["classLevel"]} student.

Return JSON only. Put the actual solution in steps, not in explanation:
Example format:
{{
  "answer": "\\(-3\\)",
  "steps": [
    "Step 1: Write the given relation in LaTeX, for example \\(y = 3\\sqrt{{x}}\\).",
    "Step 2: Apply the required theorem/formula using LaTeX notation.",
    "Step 3: Conclude the final answer in LaTeX."
  ],
  "explanation": "One short summary sentence after the step-by-step solution."
}}

{LATEX_OUTPUT_RULES}

Chapter: {detected["chapter"]}
Topic: {detected["topic"]}
Concepts: {detected["concepts"]}

Curriculum context:
{context}

CBSE marking scheme context:
{marking_scheme}

Student weak/frequent learning context:
{student_profile}

Personalized teaching focus:
{personalized_context}

Rules:
- steps must contain the full worked solution in marking-scheme order.
- Each item in steps must start with "Step N".
- Include marks only when the supplied CBSE marking scheme step has marks. Never invent marks and never copy marks from the example format.
- Use the marking scheme as a scaffold, but each returned step must do the actual mathematics/proof for this specific question. Do not return generic rubric descriptions as the solution.
- Do not put the worked solution only in explanation.
- explanation must be a brief wrap-up of at most 2 sentences.
- For theorem/proof questions, steps must follow the proof structure: construction/given, key theorem, contradiction or derivation, conclusion.
- Adapt the steps to the personalized teaching focus when present, but do not replace solution steps with study advice.
- If the student has weak concepts, add prerequisite reminders inside the relevant solution step.
- If the student often studies related units, connect briefly inside a step only when useful.

Question:
{state["question"]}
"""
    result = await structured(prompt, SolutionDraft)
    return {"solutionDraft": result.model_dump()}


async def retry_solve(state):
    detected = state["detected"]
    context = state.get("curriculumContext", {})
    marking_context = state.get("markingSchemeContext", {})
    personalized_context = state.get("personalizedContext", {})
    previous = state.get("solutionDraft", {})
    verification = state.get("verification", {})

    prompt = f"""
Re-solve this maths problem for a Class {detected["classLevel"]} student because verification found issues.

Return JSON only. Put the actual solution in steps, not in explanation:
Example format:
{{
  "answer": "\\(-3\\)",
  "steps": [
    "Step 1: Write the given relation in LaTeX, for example \\(y = 3\\sqrt{{x}}\\).",
    "Step 2: Apply the required theorem/formula using LaTeX notation.",
    "Step 3: Conclude the final answer in LaTeX."
  ],
  "explanation": "One short summary sentence after the step-by-step solution."
}}

{LATEX_OUTPUT_RULES}

Do not copy the previous answer unless it is actually correct. Recompute from the original question. Keep the step order aligned to the CBSE marking scheme when one is present. Each step must start with "Step N". Include marks only when the supplied CBSE marking scheme step has marks; never invent marks. Use the marking scheme as a scaffold, but each returned step must do the actual mathematics/proof for this specific question. Do not return generic rubric descriptions as the solution. Keep explanation to at most 2 summary sentences.

Chapter: {detected["chapter"]}
Topic: {detected["topic"]}
Concepts: {detected["concepts"]}

Curriculum context:
{context}

CBSE marking scheme context:
{marking_context.get("selected")}

Personalized teaching focus:
{personalized_context}

Previous draft:
{previous}

Verification issues:
{verification.get("issues", [])}

Question:
{state["question"]}
"""
    result = await structured(prompt, SolutionDraft)
    return {"solutionDraft": result.model_dump(), "retryCount": state.get("retryCount", 0) + 1}


async def verify(state):
    attempts = state.get("retryCount", 0) + 1
    matched_problem = state.get("curriculumContext", {}).get("matchedProblem")
    if matched_problem and matched_problem.get("answer"):
        draft_answer = state["solutionDraft"]["answer"]
        verified_answer = matched_problem["answer"]
        same = normalize(draft_answer) == normalize(verified_answer)
        return {
            "verification": {
                "isVerified": same,
                "method": "ncert-json",
                "issues": (
                    []
                    if same
                    else [
                        f"Draft answer {draft_answer} did not match stored answer {verified_answer}"
                    ]
                ),
                "confidence": 1.0,
                "verifiedAnswer": verified_answer,
                "attempts": attempts,
            }
        }

    deterministic = deterministic_check(state["question"])

    if deterministic:
        draft_answer = state["solutionDraft"]["answer"]
        verified_answer = deterministic["answer"]
        same = normalize(draft_answer) == normalize(verified_answer)

        return {
            "verification": {
                "isVerified": same,
                "method": "deterministic",
                "issues": (
                    []
                    if same
                    else [
                        f"Draft answer {draft_answer} did not match verified answer {verified_answer}"
                    ]
                ),
                "confidence": deterministic["confidence"],
                "verifiedAnswer": verified_answer,
                "attempts": attempts,
            }
        }

    prompt = f"""
Verify this solution independently.

{LATEX_OUTPUT_RULES}

Return JSON only:
Example format:
{{
  "isVerified": true,
  "issues": [],
  "confidence": 0.9,
  "correctedAnswer": null
}}

Question:
{state["question"]}

Draft:
{state["solutionDraft"]}
"""
    result = await structured(prompt, AiVerification)

    return {
        "verification": {
            "isVerified": result.isVerified,
            "method": "ai",
            "issues": result.issues,
            "confidence": result.confidence,
            "verifiedAnswer": result.correctedAnswer,
            "attempts": attempts,
        }
    }


def should_retry_or_format(state):
    verification = state.get("verification", {})
    if not verification.get("isVerified") and state.get("retryCount", 0) < 1:
        return "retry_solve"
    return "format_response"


async def format_response(state):
    detected = state["detected"]
    draft = state["solutionDraft"]
    verification = state["verification"]
    marking_context = state.get("markingSchemeContext", {})
    draft = {
        **draft,
        "steps": _solution_steps(state, draft, marking_context),
    }

    answer = verification.get("verifiedAnswer") or draft["answer"]
    display_answer = _latex_inline_math(answer)
    if not verification.get("isVerified"):
        verification = {
            **verification,
            "caution": "I could not verify the answer confidently after retrying. Review the method before relying on the final answer.",
        }

    student_answer = state.get("studentAnswer")
    student_final_answer = state.get("studentFinalAnswer") or student_answer
    is_correct = None
    if student_final_answer:
        is_correct = compare_answers(answer, student_final_answer)
        if is_correct is False:
            is_correct = await _ai_answer_equivalence(state["question"], answer, student_final_answer)

    mistake = None
    if student_answer and not is_correct:
        mistake = _mistake_diagnosis(state)
    elif student_answer and is_correct:
        mistake = "Your answer matches the verified answer."

    context = state.get("curriculumContext", {})
    marking_evaluation = None
    if student_answer:
        marking_evaluation = await evaluate_student_work(
            question=state["question"],
            student_work=student_answer,
            correct_answer=display_answer,
            marking_context=marking_context,
            detected=detected,
            solution_draft=draft,
            final_answer_correct=is_correct,
        )
        if isinstance(marking_evaluation, dict) and isinstance(marking_evaluation.get("finalAnswerCorrect"), bool):
            is_correct = marking_evaluation["finalAnswerCorrect"]
        if _lost_step_marks(marking_evaluation):
            mistake = marking_evaluation.get("improvementFocus") or marking_evaluation.get("overallFeedback")
    matched_problem = context.get("matchedProblem") or {}
    stored_hints = matched_problem.get("hints", [])
    generated_hints = await _generate_hint_pack(
        state=state,
        answer=answer,
        draft=draft,
        marking_evaluation=marking_evaluation,
        mistake=mistake,
    )
    hints = _dedupe_texts([*stored_hints[:2], *generated_hints.get("hints", [])])[:4]

    return {
        "finalResponse": {
            "detected": detected,
            "answer": display_answer,
            "isStudentCorrect": is_correct,
            "steps": draft.get("steps", []),
            "explanation": _stepwise_explanation(draft),
            "personalizedLearning": _personalized_learning_summary(state, generated_hints.get("learningFocus")),
            "mistakeDiagnosis": mistake,
            "markingScheme": _marking_scheme_summary(marking_context),
            "stepwiseMarking": marking_evaluation,
            "hints": hints or _fallback_hints(state, draft, mistake)[:4],
            "nextPractice": _next_practice(state),
            "verification": verification,
        }
    }


def _mistake_diagnosis(state):
    context = state.get("curriculumContext", {})
    matched_problem = context.get("matchedProblem") or {}
    concepts = context.get("concepts", []) or []
    distractors = matched_problem.get("distractors", []) or []
    student_answer = normalize(state.get("studentFinalAnswer") or state.get("studentAnswer"))

    for distractor in distractors:
        if normalize(distractor.get("answer")) == student_answer:
            return f"Likely issue: {distractor.get('reason')}"

    for concept in concepts:
        misconceptions = concept.get("commonMisconceptions", []) or []
        if misconceptions:
            m = misconceptions[0]
            return f"Likely concept gap: {m.get('wrongIdea')} Correction: {m.get('correction')}"

    return "Your answer does not match the verified answer. Recheck the concept and each simplification step."


def _lost_step_marks(marking_evaluation):
    if not marking_evaluation:
        return False
    total = marking_evaluation.get("totalMarks")
    awarded = marking_evaluation.get("awardedMarks")
    return isinstance(total, (int, float)) and isinstance(awarded, (int, float)) and awarded < total


def _marking_scheme_summary(marking_context):
    selected = (marking_context or {}).get("selected")
    if not selected:
        return None
    return {
        "source": (marking_context or {}).get("source"),
        "id": selected.get("id"),
        "chapter": selected.get("chapter"),
        "topic": selected.get("topic"),
        "concept": selected.get("concept"),
        "totalMarks": selected.get("totalMarks"),
        "rubric": selected.get("rubric"),
        "similarity": selected.get("similarity"),
    }


async def _generate_marking_scheme(state: dict[str, Any], retrieved_context: dict[str, Any]) -> dict[str, Any] | None:
    detected = state.get("detected", {})
    reference = _reference_marking_context(retrieved_context)
    prompt = f"""
Create a question-specific CBSE/NCERT maths marking scheme for this exact question.

{LATEX_OUTPUT_RULES}

Return JSON only with these keys:
- questionPattern: short description of this exact question type
- expectedAnswer: the answer/result/proof statement expected
- totalMarks: realistic total marks for this question
- steps: array of marking steps. Each step must have order, description, marks, acceptableAnswers.
- commonMistakes: array of likely mistakes

Rules:
- Use retrieved marking schemes only as reference. Adapt them to the actual question; do not blindly copy a generic scheme.
- If retrieved marking schemes are irrelevant or missing, use mathematical judgement to create a suitable marking scheme.
- For proof questions, the steps must match the proof logic: given/construction, theorem or key fact, derivation/contradiction, conclusion.
- For calculation questions, the steps must match the computation: identify formula/theorem, substitute, simplify/solve, final answer with units if needed.
- Assign marks according to the importance of each step. Do not use one repeated mark value unless it is actually appropriate.
- The sum of step marks must equal totalMarks.

Question:
{state["question"]}

Detected class/chapter/topic/concepts:
{detected}

Retrieved marking scheme reference:
{reference}
"""
    try:
        result = await structured(prompt, GeneratedMarkingScheme)
    except Exception:
        return None

    scheme = {
        "id": "ai-generated-question-specific",
        "board": "CBSE",
        "subject": "Math",
        "chapter": detected.get("chapter"),
        "topic": detected.get("topic"),
        "concept": ", ".join(detected.get("concepts", []) or []),
        "source": "ai-generated-question-specific",
        "question": state["question"],
        "answer": result.expectedAnswer,
        "totalMarks": result.totalMarks,
        "rubric": {
            "questionPattern": result.questionPattern,
            "steps": [step.model_dump() for step in result.steps],
            "commonMistakes": [
                {"mistake": mistake, "feedback": "Review this point in your solution."}
                for mistake in result.commonMistakes
            ],
        },
    }
    return {
        "source": "ai-generated-question-specific",
        "query": retrieved_context.get("query"),
        "selected": scheme,
        "matches": retrieved_context.get("matches", []),
        "referenceSource": retrieved_context.get("source"),
    }


def _reference_marking_context(context: dict[str, Any]) -> list[dict[str, Any]]:
    refs = context.get("matches") or ([context.get("selected")] if context.get("selected") else [])
    result = []
    for item in refs[:3]:
        if not item:
            continue
        result.append({
            "chapter": item.get("chapter"),
            "topic": item.get("topic"),
            "concept": item.get("concept"),
            "questionPattern": (item.get("rubric") or {}).get("questionPattern"),
            "totalMarks": item.get("totalMarks"),
            "steps": (item.get("rubric") or {}).get("steps", []),
            "similarity": item.get("similarity"),
        })
    return result


def _solution_steps(state, draft, marking_context):
    steps = []
    for step in draft.get("steps", []):
        steps.extend(_split_step_text(str(step)))
    if not steps:
        return []

    rubric_steps = (((marking_context or {}).get("selected") or {}).get("rubric") or {}).get("steps") or []
    has_rubric_marks = bool(rubric_steps)
    normalized = []
    for index, step in enumerate(steps, start=1):
        text = step if step.lower().startswith(f"step {index}") else f"Step {index}: {step}"
        if has_rubric_marks:
            mark_text = _rubric_mark_text(rubric_steps, index)
            if mark_text and " mark" not in text.lower():
                text = text.replace(f"Step {index}:", f"Step {index} ({mark_text}):", 1)
        else:
            text = _strip_mark_text(text)
        normalized.append(text)
    return normalized


def _split_step_text(text: str) -> list[str]:
    import re

    text = text.strip()
    if not text:
        return []
    parts = re.split(r"(?=\bStep\s+\d+\b)", text)
    cleaned = [part.strip(" \n\t:-") for part in parts if part.strip(" \n\t:-")]
    return cleaned or [text]


def _stepwise_explanation(draft):
    steps = draft.get("steps", []) or []
    if steps:
        return "\n".join(steps)
    return draft.get("explanation", "")


def _strip_mark_text(text: str) -> str:
    import re

    return re.sub(r"\s*\((?:\d+(?:\.\d+)?|½)\s*marks?\)", "", text, flags=re.IGNORECASE)


def _rubric_mark_text(rubric_steps: list[dict[str, Any]], index: int) -> str | None:
    if index > len(rubric_steps):
        return None
    marks = rubric_steps[index - 1].get("marks")
    if not isinstance(marks, (int, float)):
        return None
    value = int(marks) if float(marks).is_integer() else marks
    unit = "mark" if marks == 1 else "marks"
    return f"{value} {unit}"


def _latex_inline_math(value: Any) -> str:
    text = str(value or "").strip()
    if not text:
        return text
    if "\\(" in text or "\\[" in text:
        return text
    return f"\\({text}\\)"


async def _generate_hint_pack(state, answer, draft, marking_evaluation, mistake):
    detected = state.get("detected", {})
    profile = state.get("studentProfile", {})
    personalized_context = state.get("personalizedContext", {})
    marking_context = state.get("markingSchemeContext", {})
    prompt = f"""
Create high-quality tutoring hints for this exact Class {detected.get("classLevel")} maths question.

{LATEX_OUTPUT_RULES}

Return JSON only:
{{
  "learningFocus": "one specific sentence about what to practise or notice next",
  "hints": ["hint 1", "hint 2", "hint 3"]
}}

Rules:
- Hints must be question-specific. Mention the actual theorem, formula, substitution, diagram relation, sign check, or algebraic move needed here.
- Do not reveal the final answer: {answer}
- Hint 1 should be a gentle setup cue.
- Hint 2 should name the key move/formula/theorem and the exact quantity to substitute or compare.
- Hint 3 should be a check-yourself cue based on the likely slip or marking requirement.
- If the student has no weak concepts, still produce useful hints from the detected topic and solution steps. Do not say there is no weak concept.
- If student work is present, aim the hints at the missing or incorrect step instead of giving a generic study tip.
- Keep each hint under 28 words and usable before reading the full solution.

Question:
{state.get("question")}

Detected topic/concepts:
{detected}

Solution steps, for internal reference only:
{draft.get("steps", [])}

Marking/evaluation context:
{marking_evaluation or marking_context.get("selected")}

Mistake diagnosis:
{mistake}

Student profile and teaching focus:
{profile}
{personalized_context}
"""
    try:
        result = await structured(prompt, HintDraft)
        hints = _dedupe_texts(result.hints)
        if hints:
            return {"learningFocus": result.learningFocus, "hints": hints}
    except Exception:
        pass
    return {"learningFocus": _fallback_learning_focus(state, mistake), "hints": _fallback_hints(state, draft, mistake)}


def _fallback_hints(state, draft, mistake):
    detected = state.get("detected", {})
    hints = []
    topic = detected.get("topic")
    concepts = detected.get("concepts") or []
    if topic:
        hints.append(f"Frame the question as a {topic} problem before starting the calculation.")
    if concepts:
        hints.append(f"Use {concepts[0]} to decide the first equation or relation.")
    first_step = _first_mathematical_step(draft)
    if first_step:
        hints.append(f"Your first move should mirror this idea: {first_step}")
    if mistake:
        hints.append(f"Before finalising, check this issue: {mistake}")
    hints.append("After substituting, simplify one line at a time and verify the result against the original condition.")
    return _dedupe_texts(hints)


def _fallback_learning_focus(state, mistake):
    detected = state.get("detected", {})
    if mistake and mistake != "Your answer matches the verified answer.":
        return f"Focus on fixing this exact step: {mistake}"
    concepts = detected.get("concepts") or []
    if concepts:
        return f"Practice recognizing when to use {concepts[0]} in {detected.get('topic', 'this topic')} questions."
    if detected.get("topic"):
        return f"Practice setting up the first relation for {detected['topic']} questions before solving."
    return "Practice identifying the givens, the target quantity, and the first valid mathematical relation."


def _first_mathematical_step(draft):
    for step in draft.get("steps", []) or []:
        text = str(step).strip()
        if not text:
            continue
        import re

        text = re.sub(r"^Step\s+\d+(?:\s*\([^)]*\))?\s*:\s*", "", text, flags=re.IGNORECASE)
        if len(text) > 110:
            text = text[:107].rstrip() + "..."
        return text
    return None


def _dedupe_texts(items):
    result = []
    seen = set()
    for item in items or []:
        if not item:
            continue
        text = " ".join(str(item).split())
        key = text.lower()
        if text and key not in seen:
            seen.add(key)
            result.append(text)
    return result


async def _ai_answer_equivalence(question: str, expected_answer: str, student_answer: str) -> bool:
    prompt = f"""
Decide whether the student's answer is mathematically equivalent to the expected answer.

{LATEX_OUTPUT_RULES}

Return JSON only:
{{
  "isEquivalent": true,
  "reason": "brief reason"
}}

Rules:
- Treat algebraically equivalent expressions as the same, e.g. -(3a + 3b + 32) and -3a - 3b - 32.
- Ignore harmless formatting, spaces, expanded vs factored form, and equivalent fractions/decimals.
- Do not mark equivalent if variables, signs, domains, units, or required solution sets differ.

Question:
{question}

Expected answer:
{expected_answer}

Student answer:
{student_answer}
"""
    try:
        result = await structured(prompt, AnswerEquivalence)
        return result.isEquivalent
    except Exception:
        return False


def _next_practice(state):
    profile = state.get("studentProfile", {})
    weak = [
        _concept_label(c.get("conceptCode"))
        for c in profile.get("weakConcepts", [])
        if c.get("conceptCode")
    ]
    context = state.get("curriculumContext", {})
    current = [
        c.get("name") or _concept_label(c.get("conceptCode")) for c in context.get("concepts", [])
    ]
    detected = state.get("detected", {})
    fallback = detected.get("concepts", [])

    result = []
    for item in [*weak, *current, *fallback]:
        if item and item not in result:
            result.append(item)
    return result[:5]


def _concept_label(code: str | None) -> str | None:
    if not code:
        return None
    concept = load_ncert_data().get("conceptByCode", {}).get(code)
    if concept and concept.get("name"):
        return concept["name"]
    import re

    label = re.sub(r"^C\d+[_-]", "", code)
    label = re.sub(r"^NCERT[_-]MATH[_-]\d+[_-]", "", label)
    words = label.replace("_", " ").replace("-", " ").lower().split()
    small = {"a", "an", "and", "of", "to", "the", "in", "on", "for", "with"}
    return " ".join(word if i and word in small else word.capitalize() for i, word in enumerate(words))


def _personalized_learning_summary(state, generated_focus=None):
    context = state.get("personalizedContext", {})
    if not context.get("hasProfile"):
        return generated_focus or _fallback_learning_focus(state, None)

    focus = context.get("teachingFocus")
    if focus:
        return focus

    weak = [_concept_label(c.get("conceptCode")) for c in context.get("weakConcepts", []) if c.get("conceptCode")]
    frequent = [u.get("unit") for u in context.get("frequentUnits", []) if u.get("unit")]
    parts = []
    if weak:
        parts.append(f"Practice this with weak concepts: {', '.join(weak)}")
    if frequent:
        parts.append(f"Connect it with units you study often: {', '.join(frequent)}")
    return " ".join(parts) if parts else generated_focus or _fallback_learning_focus(state, None)


async def record_learning(state):
    if state.get("studentProfile") is not None:
        return {}
    return record_attempt(state)
