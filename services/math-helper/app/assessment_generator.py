from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field
from typing import Any, Optional

from curriculum_data import load_ncert_data, _score
from llm import structured
from marking_scheme import retrieve_marking_scheme_context
from schemas import AssessmentQuestion, ChapterTestRequest, QuestionEditRequest, WeeklyAssessmentRequest
from student_store import get_student_profile


LATEX_OUTPUT_RULES = r"""
LaTeX formatting rules for all generated math content:
- Write mathematical expressions, equations, formulas, answer choices, units attached to quantities, intervals, sets, and final answers in LaTeX.
- Use \( ... \) for inline math and \[ ... \] for displayed multi-line or important equations.
- Do not use raw $...$ or $$...$$ delimiters.
- Keep JSON valid: LaTeX must stay inside normal JSON string values, with no markdown code fences.
- Plain explanatory words may remain normal text; only mathematical notation needs LaTeX delimiters.
""".strip()


class GeneratedSolution(BaseModel):
    model_config = ConfigDict(extra="forbid")

    finalAnswer: str
    steps: list[str] = []
    explanation: str


class GeneratedQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: str
    answer: str
    difficultyLevel: int = Field(ge=1, le=5)
    difficultyTag: str = "medium"
    estimatedTimeSec: int = 60
    questionType: str = "FREE_RESPONSE"
    options: Optional[list[str]] = None
    conceptCodes: list[str] = []
    hints: list[str] = []
    solution: GeneratedSolution


class GeneratedQuestions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    questions: list[GeneratedQuestion]


class EditedQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: str
    answer: Optional[str] = None
    difficultyLevel: int = Field(default=3, ge=1, le=5)
    difficultyTag: Optional[str] = None
    estimatedTimeSec: int = 60
    questionType: str = "FREE_RESPONSE"
    options: Optional[list[str]] = None
    conceptCodes: list[str] = []
    hints: list[str] = []
    solution: Optional[GeneratedSolution] = None


def _blueprint(code: str) -> dict[str, Any]:
    for blueprint in load_ncert_data()["blueprints"].get("blueprints", []):
        if blueprint.get("blueprintCode") == code:
            return blueprint
    raise ValueError(f"Missing assessment blueprint: {code}")


def _chapter_by_request(req: ChapterTestRequest) -> dict[str, Any] | None:
    data = load_ncert_data()
    chapters = list(data["chapterByCode"].values())
    if req.chapterCode:
        exact = data["chapterByCode"].get(req.chapterCode)
        if exact:
            return exact
        req = req.model_copy(update={"chapter": req.chapter or req.chapterCode})
    if req.chapter:
        ranked = []
        for chapter in chapters:
            topic_text = " ".join(
                f"{topic.get('titleEn', '')} {topic.get('topicCode', '')}"
                for topic in chapter.get("topics", [])
            )
            haystack = " ".join([
                str(chapter.get("chapterCode", "")),
                str(chapter.get("titleEn", "")),
                str(chapter.get("titleKo", "")),
                str(chapter.get("titleHi", "")),
                str(chapter.get("unitName", "")),
                topic_text,
            ])
            score = _score(req.chapter, haystack)
            if chapter.get("classLevel") == req.classLevel:
                score += 0.15
            ranked.append((score, chapter))
        ranked.sort(key=lambda item: item[0], reverse=True)
        if ranked and ranked[0][0] >= 0.12:
            return ranked[0][1]
    label = req.chapter or req.chapterCode
    if label:
        return {
            "chapterCode": f"CUSTOM-C{req.classLevel}-{_slug(label)}",
            "chapterNumber": 0,
            "titleEn": label,
            "unitName": label,
            "classLevel": req.classLevel,
            "topics": [],
            "custom": True,
        }
    return None


def _slug(value: str) -> str:
    return "-".join(value.strip().upper().replace("_", "-").split())[:60] or "CHAPTER"


def _concept_name(code: str) -> str:
    concept = load_ncert_data()["conceptByCode"].get(code)
    return concept.get("name") if concept else code


def _problem_to_question(problem: dict[str, Any], reason: str) -> dict[str, Any]:
    return {
        "questionId": problem.get("problemKey"),
        "source": problem.get("source", "NCERT"),
        "classLevel": problem.get("classLevel"),
        "chapterCode": problem.get("chapterCode"),
        "topicCode": problem.get("topicCode"),
        "conceptCodes": problem.get("conceptCodes", []),
        "difficultyLevel": problem.get("difficultyLevel", 2),
        "difficultyTag": _difficulty_tag(problem.get("difficultyLevel", 2)),
        "estimatedTimeSec": problem.get("estimatedTimeSec", 60),
        "questionType": problem.get("questionType", "FREE_RESPONSE"),
        "options": problem.get("options"),
        "body": problem.get("body"),
        "answer": problem.get("answer"),
        "hints": problem.get("hints", []),
        "solution": problem.get("solution"),
        "adaptiveReason": reason,
    }


def _target_difficulties(distribution: dict[str, int], count: int) -> list[int]:
    targets: list[int] = []
    for level, level_count in distribution.items():
        targets.extend([int(level)] * int(level_count))
    while len(targets) < count:
        targets.append(3)
    return targets[:count]


def _requested_difficulty_levels(difficulty: Optional[str], count: int, distribution: dict[str, int]) -> list[int]:
    if difficulty == "easy":
        return [2] * count
    if difficulty == "medium":
        return [3] * count
    if difficulty == "difficult":
        return [4] * count
    return _target_difficulties(distribution, count)


def _difficulty_generation_rule(difficulty: Optional[str]) -> str:
    if difficulty:
        return f"Every question must be {difficulty}; set difficultyTag to {difficulty} and difficultyLevel accordingly."
    return "Label each question with difficultyTag: easy, medium, or difficult. Do not force a fixed number in each category."


def _question_type_generation_rule(question_type: Optional[str]) -> str:
    if question_type == "MCQ":
        return "Every question must be MCQ with exactly four options; the answer must identify the correct option and value."
    if question_type == "FREE_RESPONSE":
        return "Every question must be FREE_RESPONSE/descriptive, require steps, and include a stepwise CBSE-style solution. Do not include options."
    return "Include both MCQ and FREE_RESPONSE questions. MCQs need exactly four options; FREE_RESPONSE questions need stepwise CBSE-style solutions."


def _apply_requested_specs(question: dict[str, Any], difficulty: Optional[str], question_type: Optional[str]) -> dict[str, Any]:
    if difficulty:
        question["difficultyTag"] = difficulty
        question["difficultyLevel"] = _difficulty_level_for_tag(difficulty, question.get("difficultyLevel", 3))
    if question_type:
        question["questionType"] = question_type
        if question_type == "FREE_RESPONSE":
            question["options"] = None
    return question


def _student_sets(profile: dict[str, Any]) -> tuple[set[str], set[str], set[str]]:
    weak = {c.get("conceptCode") for c in profile.get("weakConcepts", []) if c.get("conceptCode")}
    frequent_units = {u.get("unit") for u in profile.get("frequentUnits", []) if u.get("unit")}
    recent_wrong = set()
    for note in profile.get("recentWrongNotes", []):
        recent_wrong.update(code for code in note.get("conceptCodes", []) if code)
    return weak, frequent_units, recent_wrong


def _rank_problem(problem: dict[str, Any], target_difficulty: int, profile: dict[str, Any], chapter_code: Optional[str] = None) -> tuple[float, str]:
    weak, frequent_units, recent_wrong = _student_sets(profile)
    concepts = set(problem.get("conceptCodes", []))
    score = 1.0 - min(abs(problem.get("difficultyLevel", 3) - target_difficulty), 4) * 0.12
    reasons = []

    if concepts & weak:
        score += 0.55
        reasons.append("targets weak concepts")
    if concepts & recent_wrong:
        score += 0.35
        reasons.append("revisits recent mistakes")
    if problem.get("chapterCode") in frequent_units:
        score += 0.2
        reasons.append("balances frequently studied units")
    if chapter_code and problem.get("chapterCode") == chapter_code:
        score += 0.25
        reasons.append("matches selected chapter")

    return score, ", ".join(reasons) or "matches blueprint difficulty"


def _select_questions(candidates: list[dict[str, Any]], count: int, difficulties: list[int], profile: dict[str, Any], chapter_code: Optional[str] = None) -> list[dict[str, Any]]:
    selected: list[dict[str, Any]] = []
    used: set[str] = set()

    for target in difficulties:
        ranked = []
        for problem in candidates:
            key = problem.get("problemKey")
            if key in used:
                continue
            score, reason = _rank_problem(problem, target, profile, chapter_code)
            ranked.append((score, reason, problem))
        ranked.sort(key=lambda item: item[0], reverse=True)
        if not ranked:
            break
        _, reason, problem = ranked[0]
        used.add(problem.get("problemKey"))
        selected.append(_problem_to_question(problem, reason))
        if len(selected) == count:
            break

    return selected


async def _generate_fill_questions(
    assessment_type: str,
    class_level: int,
    count: int,
    concept_codes: list[str],
    chapter: Optional[dict[str, Any]],
    profile: dict[str, Any],
    difficulty: Optional[str] = None,
    question_type: Optional[str] = None,
) -> list[dict[str, Any]]:
    if count <= 0:
        return []

    concept_names = [f"{code}: {_concept_name(code)}" for code in concept_codes]
    prompt = f"""
Generate {count} original NCERT/CBSE-style maths questions for a Class {class_level} student.

{LATEX_OUTPUT_RULES}

Return JSON only:
{{
  "questions": [
    {{
      "body": "question text",
      "answer": "final answer",
      "difficultyLevel": 2,
      "difficultyTag": "easy | medium | difficult",
      "estimatedTimeSec": 90,
      "questionType": "MCQ | FREE_RESPONSE",
      "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
      "conceptCodes": ["concept code"],
      "hints": ["hint 1"],
      "solution": {{"finalAnswer": "answer", "steps": ["step 1"], "explanation": "short explanation"}}
    }}
  ]
}}

Assessment type: {assessment_type}
Chapter: {chapter}
Allowed concept codes and names: {concept_names}
Student profile for adaptation: {profile}

Question specifications:
- {_difficulty_generation_rule(difficulty)}
- {_question_type_generation_rule(question_type)}

Use only the provided concept codes. If none are provided, use an empty conceptCodes array. Keep answers concise and include a clear solution object.
"""
    generated = await structured(prompt, GeneratedQuestions)
    questions = []
    for index, question in enumerate(generated.questions[:count], start=1):
        data = question.model_dump()
        questions.append(_apply_requested_specs({
            "questionId": f"AI-{assessment_type}-{index}",
            "source": "AI_GENERATED",
            "classLevel": class_level,
            "chapterCode": chapter.get("chapterCode") if chapter else None,
            "topicCode": None,
            "conceptCodes": data.get("conceptCodes", []),
            "difficultyLevel": _difficulty_level_for_tag(_normalize_difficulty_tag(data.get("difficultyTag"), data.get("difficultyLevel", 3)), data.get("difficultyLevel", 3)),
            "difficultyTag": _normalize_difficulty_tag(data.get("difficultyTag"), data.get("difficultyLevel", 3)),
            "estimatedTimeSec": data.get("estimatedTimeSec", 60),
            "questionType": _normalize_question_type(data.get("questionType"), data.get("options")),
            "options": _clean_options(data.get("options")) if _normalize_question_type(data.get("questionType"), data.get("options")) == "MCQ" else None,
            "body": data.get("body"),
            "answer": data.get("answer"),
            "hints": data.get("hints", []),
            "solution": data.get("solution"),
            "adaptiveReason": "generated to complete the adaptive blueprint",
        }, difficulty, question_type))
    return questions


async def edit_assessment_question(req: QuestionEditRequest) -> AssessmentQuestion:
    question = dict(req.question or {})
    body = str(question.get("body") or "").strip()
    instruction = req.instruction.strip()
    if not body:
        raise ValueError("question.body is required")
    if not instruction:
        raise ValueError("instruction is required")

    prompt = f"""
Edit exactly one maths assessment question according to the teacher's instruction.

{LATEX_OUTPUT_RULES}

Rules:
- Return JSON only for the edited question content.
- Update only what the teacher requested.
- Preserve unchanged meaning, class level, chapter, topic, concepts, and difficulty unless the instruction asks to change them.
- For MCQ questions, keep exactly four options unless the teacher asks otherwise, and ensure the answer matches the correct option.
- For FREE_RESPONSE questions, do not include options.
- Include a concise solution object when useful.

Current question JSON:
{question}

Teacher instruction:
{instruction}

Return JSON with keys: body, answer, difficultyLevel, difficultyTag, estimatedTimeSec, questionType, options, conceptCodes, hints, solution.
""".strip()

    edited = await structured(prompt, EditedQuestion)
    question_type = _normalize_question_type(edited.questionType, edited.options)
    difficulty_tag = _normalize_difficulty_tag(edited.difficultyTag, edited.difficultyLevel)
    updated = {**question, **edited.model_dump()}
    updated["body"] = edited.body.strip()
    updated["questionId"] = str(question.get("questionId") or "edited-question")
    updated["source"] = str(question.get("source") or "AI_EDIT")
    updated["classLevel"] = int(question.get("classLevel") or 12)
    updated["chapterCode"] = question.get("chapterCode")
    updated["topicCode"] = question.get("topicCode")
    updated["conceptCodes"] = edited.conceptCodes or question.get("conceptCodes") or []
    updated["difficultyLevel"] = _difficulty_level_for_tag(difficulty_tag, edited.difficultyLevel)
    updated["difficultyTag"] = difficulty_tag
    updated["questionType"] = question_type
    updated["hints"] = edited.hints or question.get("hints") or []
    updated["options"] = _clean_options(edited.options) if question_type == "MCQ" else None
    return AssessmentQuestion.model_validate(updated)


async def _generate_complete_chapter_questions(
    class_level: int,
    chapter: dict[str, Any],
    concept_codes: list[str],
    ncert_references: list[dict[str, Any]],
    exam_references: list[dict[str, Any]],
    profile: dict[str, Any],
    requested_count: Optional[int] = None,
    difficulty: Optional[str] = None,
    question_type: Optional[str] = None,
) -> list[dict[str, Any]]:
    concept_names = [f"{code}: {_concept_name(code)}" for code in concept_codes]
    target_instruction = (
        f"Generate about {requested_count} questions only if that is enough to cover the chapter well. "
        "If coverage needs more questions, generate more."
        if requested_count
        else "Generate as many questions as needed to cover the chapter well. Do not use a fixed category quota."
    )
    prompt = f"""
Create a full chapter-wise NCERT/CBSE maths test for a Class {class_level} student.

{LATEX_OUTPUT_RULES}

Return JSON only:
{{
  "questions": [
    {{
      "body": "question text",
      "answer": "final answer or correct option",
      "difficultyLevel": 3,
      "difficultyTag": "easy | medium | difficult",
      "estimatedTimeSec": 120,
      "questionType": "MCQ | FREE_RESPONSE",
      "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
      "conceptCodes": ["concept code"],
      "hints": ["specific hint"],
      "solution": {{"finalAnswer": "answer", "steps": ["Step 1: ..."], "explanation": "short explanation"}}
    }}
  ]
}}

Chapter:
{chapter}

Allowed concept codes and names:
{concept_names}

NCERT/book problem references. Use these to understand textbook style and concept coverage; do not copy exact questions:
{ncert_references}

CBSE marking-scheme / actual-exam style references retrieved for this chapter. Use these to understand question patterns, step requirements, marks, and common mistakes; do not copy exact questions:
{exam_references}

Student profile for adaptive emphasis:
{profile}

Generation rules:
- {target_instruction}
- Cover every allowed concept code at least once when concept codes are provided.
- Include mixed concept questions where the chapter naturally requires them.
- {_question_type_generation_rule(question_type)}
- {_difficulty_generation_rule(difficulty)}
- difficultyLevel must match the tag: easy 1-2, medium 3, difficult 4-5.
- Prefer exam-like phrasing, theorem/application/proof/calculation patterns, and common traps from the references.
- Adapt extra coverage toward weak concepts and recent wrong-note concepts, but still cover the whole chapter.
- Use only provided concept codes. If a question is integrative, include all relevant provided codes.
- Hints must be question-specific and must not reveal the final answer.
- Avoid duplicate templates, numeric-only clones, and generic questions like "solve using formula" without context.
"""
    generated = await structured(prompt, GeneratedQuestions)
    questions = []
    for index, question in enumerate(generated.questions, start=1):
        data = question.model_dump()
        tag = _normalize_difficulty_tag(data.get("difficultyTag"), data.get("difficultyLevel", 3))
        generated_question_type = _normalize_question_type(data.get("questionType"), data.get("options"))
        questions.append(_apply_requested_specs({
            "questionId": f"AI-CHAPTER_TEST-{index}",
            "source": "AI_GENERATED_CHAPTER_EXAM",
            "classLevel": class_level,
            "chapterCode": chapter.get("chapterCode"),
            "topicCode": None,
            "conceptCodes": _allowed_codes(data.get("conceptCodes", []), concept_codes),
            "difficultyLevel": _difficulty_level_for_tag(tag, data.get("difficultyLevel", 3)),
            "difficultyTag": tag,
            "estimatedTimeSec": data.get("estimatedTimeSec", 90),
            "questionType": generated_question_type,
            "options": _clean_options(data.get("options")) if generated_question_type == "MCQ" else None,
            "body": data.get("body"),
            "answer": data.get("answer"),
            "hints": data.get("hints", []),
            "solution": data.get("solution"),
            "adaptiveReason": "generated from chapter concepts, NCERT references, and CBSE marking-scheme patterns",
        }, difficulty, question_type))
    return questions


async def _generate_complete_weak_concept_questions(
    class_level: int,
    concept_codes: list[str],
    ncert_references: list[dict[str, Any]],
    exam_references: list[dict[str, Any]],
    profile: dict[str, Any],
    requested_count: Optional[int] = None,
    difficulty: Optional[str] = None,
    question_type: Optional[str] = None,
) -> list[dict[str, Any]]:
    concept_names = [f"{code}: {_concept_name(code)}" for code in concept_codes]
    target_instruction = (
        f"Generate about {requested_count} questions only if that is enough to test the weak-concept syllabus well. "
        "If coverage needs more questions, generate more."
        if requested_count
        else "Generate as many questions as needed to test the weak-concept syllabus well. Do not use a fixed category quota."
    )
    prompt = f"""
Create a weekly adaptive NCERT/CBSE maths test for a Class {class_level} student.

{LATEX_OUTPUT_RULES}

Return JSON only:
{{
  "questions": [
    {{
      "body": "question text",
      "answer": "final answer or correct option",
      "difficultyLevel": 3,
      "difficultyTag": "easy | medium | difficult",
      "estimatedTimeSec": 120,
      "questionType": "MCQ | FREE_RESPONSE",
      "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
      "conceptCodes": ["concept code"],
      "hints": ["specific hint"],
      "solution": {{"finalAnswer": "answer", "steps": ["Step 1: ..."], "explanation": "short explanation"}}
    }}
  ]
}}

Weak-concept syllabus. These are the only concepts this weekly test should assess:
{concept_names}

NCERT/book problem references. Use these to understand textbook style and concept coverage; do not copy exact questions:
{ncert_references}

CBSE marking-scheme / actual-exam style references retrieved for these concepts. Use these to understand question patterns, step requirements, marks, and common mistakes; do not copy exact questions:
{exam_references}

Student profile for adaptive emphasis:
{profile}

Generation rules:
- {target_instruction}
- Cover every weak concept code at least once when possible.
- The syllabus is only the weak concepts above; do not add unrelated chapter coverage.
- {_question_type_generation_rule(question_type)}
- {_difficulty_generation_rule(difficulty)}
- difficultyLevel must match the tag: easy 1-2, medium 3, difficult 4-5.
- Prefer exam-like phrasing, theorem/application/proof/calculation patterns, and common traps from the references.
- Use only provided concept codes. If a question is integrative, include all relevant provided codes.
- Hints must be question-specific and must not reveal the final answer.
- Avoid duplicate templates, numeric-only clones, and generic questions like "solve using formula" without context.
"""
    generated = await structured(prompt, GeneratedQuestions)
    questions = []
    for index, question in enumerate(generated.questions, start=1):
        data = question.model_dump()
        tag = _normalize_difficulty_tag(data.get("difficultyTag"), data.get("difficultyLevel", 3))
        generated_question_type = _normalize_question_type(data.get("questionType"), data.get("options"))
        questions.append(_apply_requested_specs({
            "questionId": f"AI-WEEKLY_ADAPTIVE-{index}",
            "source": "AI_GENERATED_WEAK_CONCEPT_EXAM",
            "classLevel": class_level,
            "chapterCode": None,
            "topicCode": None,
            "conceptCodes": _allowed_codes(data.get("conceptCodes", []), concept_codes),
            "difficultyLevel": _difficulty_level_for_tag(tag, data.get("difficultyLevel", 3)),
            "difficultyTag": tag,
            "estimatedTimeSec": data.get("estimatedTimeSec", 90),
            "questionType": generated_question_type,
            "options": _clean_options(data.get("options")) if generated_question_type == "MCQ" else None,
            "body": data.get("body"),
            "answer": data.get("answer"),
            "hints": data.get("hints", []),
            "solution": data.get("solution"),
            "adaptiveReason": "generated from weak concepts, NCERT references, and CBSE marking-scheme patterns",
        }, difficulty, question_type))
    return questions


async def _chapter_exam_references(chapter: dict[str, Any], concept_codes: list[str], profile: dict[str, Any]) -> dict[str, Any]:
    concept_names = [_concept_name(code) for code in concept_codes]
    weak, _, recent_wrong = _student_sets(profile)
    query = "\n".join([
        f"Class {chapter.get('classLevel')} Mathematics chapter test",
        f"Chapter: {chapter.get('titleEn')} {chapter.get('chapterCode')}",
        f"Unit: {chapter.get('unitName')}",
        f"Topics: {', '.join(topic.get('titleEn', '') for topic in chapter.get('topics', []))}",
        f"Concepts: {', '.join(concept_names)}",
        f"Student weak/recent concepts: {', '.join(code for code in [*weak, *recent_wrong] if code)}",
        "Retrieve actual exam-style marking schemes and question patterns for this chapter.",
    ])
    return await retrieve_marking_scheme_context(
        query,
        {
            "chapter": chapter.get("titleEn"),
            "topic": ", ".join(topic.get("titleEn", "") for topic in chapter.get("topics", [])),
            "concepts": concept_names,
        },
        limit=12,
    )


async def _weak_concept_exam_references(class_level: int, concept_codes: list[str], profile: dict[str, Any]) -> dict[str, Any]:
    concept_names = [_concept_name(code) for code in concept_codes]
    query = "\n".join([
        f"Class {class_level} Mathematics weekly weak-concept test",
        f"Weak concepts: {', '.join(concept_names)}",
        f"Weak concept codes: {', '.join(concept_codes)}",
        "Retrieve actual exam-style marking schemes and question patterns for these concepts.",
    ])
    return await retrieve_marking_scheme_context(
        query,
        {
            "chapter": "Weekly weak-concept assessment",
            "topic": ", ".join(concept_names),
            "concepts": concept_names,
            "studentProfile": profile,
        },
        limit=12,
    )


def _chapter_ncert_references(candidates: list[dict[str, Any]], concept_codes: list[str]) -> list[dict[str, Any]]:
    refs = []
    covered: set[str] = set()
    ordered = sorted(
        candidates,
        key=lambda p: (
            len(set(p.get("conceptCodes", [])) - covered) == 0,
            p.get("difficultyLevel", 3),
            p.get("problemKey", ""),
        ),
    )
    for problem in ordered:
        concepts = set(problem.get("conceptCodes", []))
        if concept_codes and not concepts.intersection(concept_codes):
            continue
        refs.append(_summarize_problem_reference(problem))
        covered.update(concepts)
        if len(refs) >= 30 and (not concept_codes or covered.issuperset(set(concept_codes))):
            break
    return refs[:40]


def _summarize_problem_reference(problem: dict[str, Any]) -> dict[str, Any]:
    solution = problem.get("solution") or {}
    return {
        "source": problem.get("source", "NCERT"),
        "questionType": problem.get("questionType", "FREE_RESPONSE"),
        "difficultyLevel": problem.get("difficultyLevel", 3),
        "conceptCodes": problem.get("conceptCodes", []),
        "body": problem.get("body"),
        "answer": problem.get("answer"),
        "solutionPattern": {
            "steps": solution.get("steps", [])[:4],
            "explanation": solution.get("explanation"),
        } if solution else None,
    }


def _normalize_difficulty_tag(tag: Any, level: int) -> str:
    value = str(tag or "").strip().lower()
    if value in {"easy", "medium", "difficult"}:
        return value
    return _difficulty_tag(level)


def _difficulty_tag(level: Any) -> str:
    try:
        value = int(level)
    except Exception:
        value = 3
    if value <= 2:
        return "easy"
    if value >= 4:
        return "difficult"
    return "medium"


def _difficulty_level_for_tag(tag: str, level: Any) -> int:
    try:
        value = int(level)
    except Exception:
        value = 3
    if tag == "easy":
        return min(max(value, 1), 2)
    if tag == "difficult":
        return min(max(value, 4), 5)
    return 3


def _normalize_question_type(question_type: Any, options: Any) -> str:
    value = str(question_type or "").strip().upper()
    if value in {"MCQ", "MULTIPLE_CHOICE"}:
        return "MCQ"
    if isinstance(options, list) and len(options) >= 4:
        return "MCQ"
    return "FREE_RESPONSE"


def _clean_options(options: Any) -> list[str] | None:
    if not isinstance(options, list):
        return None
    cleaned = [" ".join(str(option).split()) for option in options if str(option).strip()]
    return cleaned[:4] if len(cleaned) >= 4 else None


def _allowed_codes(codes: list[str], allowed: list[str]) -> list[str]:
    if not allowed:
        return []
    allowed_set = set(allowed)
    result = []
    for code in codes:
        if code in allowed_set and code not in result:
            result.append(code)
    return result


def _revision_focus(questions: list[dict[str, Any]], profile: dict[str, Any]) -> list[str]:
    weak, _, recent_wrong = _student_sets(profile)
    ordered: list[str] = []
    for code in [*weak, *recent_wrong]:
        if code and code not in ordered:
            ordered.append(code)
    for question in questions:
        for code in question.get("conceptCodes", []):
            if code and code not in ordered:
                ordered.append(code)
    return ordered[:6]


async def generate_chapter_test(req: ChapterTestRequest) -> dict[str, Any]:
    data = load_ncert_data()
    blueprint = _blueprint("CHAPTER_TEST_DEFAULT")
    profile = req.studentProfile or get_student_profile(req.userId)
    chapter = _chapter_by_request(req)
    if not chapter:
        raise ValueError("chapterCode or chapter is required")

    chapter_code = chapter.get("chapterCode")
    class_level = chapter.get("classLevel") or req.classLevel
    candidates = [
        problem for problem in data["problems"].get("problems", [])
        if problem.get("classLevel") == class_level and problem.get("chapterCode") == chapter_code
    ]
    if req.questionType:
        candidates = [
            problem for problem in candidates
            if _normalize_question_type(problem.get("questionType"), problem.get("options")) == req.questionType
        ]
    if req.difficulty:
        candidates = [
            problem for problem in candidates
            if _difficulty_tag(problem.get("difficultyLevel", 3)) == req.difficulty
        ]
    concept_codes = []
    for topic in chapter.get("topics", []):
        concept_codes.extend(topic.get("conceptCodes", []))
    concept_codes = list(dict.fromkeys(concept_codes))

    ncert_references = _chapter_ncert_references(candidates, concept_codes)
    exam_context = await _chapter_exam_references(chapter, concept_codes, profile)
    try:
        selected = await _generate_complete_chapter_questions(
            class_level=class_level,
            chapter=chapter,
            concept_codes=concept_codes,
            ncert_references=ncert_references,
            exam_references=exam_context.get("matches", []),
            profile=profile,
            requested_count=req.questionCount,
            difficulty=req.difficulty,
            question_type=req.questionType,
        )
    except Exception:
        selected = []

    if not selected:
        fallback_count = req.questionCount or max(12, min(40, len(concept_codes) * 2 or blueprint.get("questionCount", 10)))
        difficulties = _requested_difficulty_levels(req.difficulty, fallback_count, blueprint.get("difficultyDistribution", {}))
        selected = _select_questions(candidates, fallback_count, difficulties, profile, chapter_code)
        selected.extend(await _generate_fill_questions(
            "CHAPTER_TEST",
            class_level,
            fallback_count - len(selected),
            concept_codes,
            chapter,
            profile,
            req.difficulty,
            req.questionType,
        ))
    if req.questionCount:
        selected = selected[:req.questionCount]

    duration_minutes = max(
        blueprint.get("durationMinutes", 20),
        round(sum(q.get("estimatedTimeSec", 60) for q in selected) / 60),
    )

    return {
        "assessmentType": "CHAPTER_TEST",
        "title": f"{chapter.get('titleEn', chapter_code)} Adaptive Chapter Test",
        "classLevel": class_level,
        "chapterCode": chapter_code,
        "durationMinutes": duration_minutes,
        "questionCount": len(selected),
        "adaptiveBasis": {
            "blueprintCode": blueprint.get("blueprintCode"),
            "weakConcepts": profile.get("weakConcepts", []),
            "frequentUnits": profile.get("frequentUnits", []),
            "selectionPolicy": {
                "mode": "chapter-wide-ai-generation",
                "coverage": "selected chapter concepts",
                "difficulty": req.difficulty or "tagged as easy, medium, or difficult without fixed category quotas",
                "questionType": req.questionType or "mixed MCQ and descriptive",
            },
            "markingSchemeSource": exam_context.get("source"),
            "markingSchemeReferences": len(exam_context.get("matches", [])),
            "ncertProblemReferences": len(ncert_references),
        },
        "revisionFocus": _revision_focus(selected, profile),
        "questions": selected,
    }


async def generate_weekly_assessment(req: WeeklyAssessmentRequest) -> dict[str, Any]:
    data = load_ncert_data()
    blueprint = _blueprint("WEEKLY_ADAPTIVE_DEFAULT")
    profile = req.studentProfile or get_student_profile(req.userId)
    question_count = req.questionCount or blueprint.get("questionCount", 15)
    weak, _, _ = _student_sets(profile)

    if not weak:
        raise ValueError("No weak concepts available yet. Solve and submit a few practice answers first so the weekly test can target your weak areas.")

    weak_concept_codes = list(dict.fromkeys(
        [
            item.get("conceptCode")
            for item in profile.get("weakConcepts", [])
            if item.get("conceptCode") in weak
        ]
        or [code for code in weak if code]
    ))

    candidates = []
    for problem in data["problems"].get("problems", []):
        if req.classLevel and problem.get("classLevel") != req.classLevel:
            continue
        if req.questionType and _normalize_question_type(problem.get("questionType"), problem.get("options")) != req.questionType:
            continue
        if req.difficulty and _difficulty_tag(problem.get("difficultyLevel", 3)) != req.difficulty:
            continue
        concepts = set(problem.get("conceptCodes", []))
        if not concepts.intersection(weak):
            continue
        candidates.append(problem)

    class_level = req.classLevel or (candidates[0].get("classLevel") if candidates else None)
    if not class_level:
        for code in weak_concept_codes:
            concept = data["conceptByCode"].get(code)
            if concept and concept.get("classLevel"):
                class_level = concept.get("classLevel")
                break
    class_level = class_level or 7
    ncert_references = _chapter_ncert_references(candidates, weak_concept_codes)
    exam_context = await _weak_concept_exam_references(class_level, weak_concept_codes, profile)

    try:
        selected = await _generate_complete_weak_concept_questions(
            class_level=class_level,
            concept_codes=weak_concept_codes,
            ncert_references=ncert_references,
            exam_references=exam_context.get("matches", []),
            profile=profile,
            requested_count=question_count,
            difficulty=req.difficulty,
            question_type=req.questionType,
        )
    except Exception:
        selected = []

    if not selected:
        difficulties = _requested_difficulty_levels(req.difficulty, question_count, blueprint.get("difficultyDistribution", {}))
        selected = _select_questions(candidates, question_count, difficulties, profile)
        selected.extend(await _generate_fill_questions(
            "WEEKLY_ADAPTIVE",
            class_level,
            question_count - len(selected),
            weak_concept_codes,
            None,
            profile,
            req.difficulty,
            req.questionType,
        ))
    selected = selected[:question_count]

    duration_minutes = max(
        blueprint.get("durationMinutes", 30),
        round(sum(q.get("estimatedTimeSec", 60) for q in selected) / 60),
    )

    return {
        "assessmentType": "WEEKLY_ADAPTIVE",
        "title": "Weekly Weak Concepts Test",
        "classLevel": class_level,
        "chapterCode": None,
        "durationMinutes": duration_minutes,
        "questionCount": len(selected),
        "adaptiveBasis": {
            "blueprintCode": blueprint.get("blueprintCode"),
            "weakConcepts": profile.get("weakConcepts", []),
            "selectionPolicy": {
                "mode": "weak-concept-ai-generation",
                "coverage": "only current weak concepts",
                "difficulty": req.difficulty or "tagged as easy, medium, or difficult without fixed category quotas",
                "questionType": req.questionType or "mixed MCQ and descriptive",
            },
            "markingSchemeSource": exam_context.get("source"),
            "markingSchemeReferences": len(exam_context.get("matches", [])),
            "ncertProblemReferences": len(ncert_references),
        },
        "revisionFocus": _revision_focus(selected, profile),
        "questions": selected,
    }
