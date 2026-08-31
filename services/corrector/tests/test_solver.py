"""Tests for the homework solver prompt, salvage, and schemas."""

import asyncio
from unittest.mock import AsyncMock, patch

from app.prompts import SOLVER_PROMPT
from app.schemas import (
    ExtractedQuestion,
    ModelSolution,
    OrBranch,
    QuestionMarks,
    QuestionOnlySetup,
    QuestionSolution,
    SolutionStep,
    SolveResult,
    SolverOutput,
)
from app.solver import (
    coerce_question_solution,
    final_answer_matches_choice,
    is_proof_question,
    parse_mcq_choices,
    render_class_audience,
    required_subpart_labels,
    solver_output_to_question_solution,
    synthesize_steps_from_answer,
    solve_questions,
)
from app.utils import format_prompt_template


def test_solver_prompt_format_substitutes_fields():
    rendered = format_prompt_template(
        SOLVER_PROMPT,
        class_audience="Class 12 (NCERT) students",
        question_number="3(a)",
        max_marks=2,
        question=r"Differentiate \(\sin x\).",
    )
    assert "Class 12 (NCERT) students" in rendered
    assert "3(a)" in rendered
    assert "2 marks" in rendered
    assert r"\(\sin x\)" in rendered
    assert '"solution"' in rendered
    assert "Do **not** break the solution into numbered steps" in rendered
    assert "Match length to the marks" in rendered
    assert "Solve THIS stem only" in rendered
    assert "Treat the stem as an MCQ only" in rendered
    assert "compulsory parts, not choices" in rendered
    assert "one of those printed options" in rendered
    assert "Never invent a" in rendered
    assert "value that is not listed" in rendered
    assert "do not answer 300" in rendered
    assert "3×3! = 18" in rendered
    assert "finalAnswer MUST list every part with" in rendered
    assert 'Put the CLAIM or required result in finalAnswer' in rendered
    assert "Hence proved" in rendered
    assert "{question}" not in rendered
    assert "{question_number}" not in rendered
    assert "{class_audience}" not in rendered
    assert '"id": "s1"' not in rendered


def test_render_class_audience_uses_classroom_or_fallback():
    assert render_class_audience(12) == "Class 12 (NCERT) students"
    assert render_class_audience(None) == "Class 9-10 students (age 13-15)"


def test_model_solution_schema_round_trip():
    solution = ModelSolution(
        questionNumber="1",
        solution=r"Use the product rule. Answer is \(\cos x\).",
        steps=[
            SolutionStep(id="s1", text=r"Use the product rule. Answer is \(\cos x\)."),
        ],
        finalAnswer=r"\(\cos x\)",
        keyIdea="The derivative of sin x is cos x.",
    )
    payload = SolveResult(items=[solution]).model_dump()
    restored = SolveResult.model_validate(payload)
    assert restored.items[0].questionNumber == "1"
    assert restored.items[0].solution.startswith("Use the product rule")
    assert restored.items[0].steps[0].id == "s1"
    assert QuestionSolution.model_validate(restored.items[0].model_dump(exclude={"questionNumber"}))


def test_synthesize_steps_from_final_answer():
    steps = synthesize_steps_from_answer(
        QuestionSolution(steps=[], finalAnswer="(c) 1", keyIdea=None)
    )
    assert steps is not None
    assert len(steps) == 1
    assert steps[0].text == "(c) 1"


def test_solver_output_maps_continuous_text_to_one_step():
    coerced = solver_output_to_question_solution(
        SolverOutput(
            solution="Using the chain rule, the derivative is 2x.",
            finalAnswer="2x",
            keyIdea="Chain rule",
        )
    )
    assert coerced is not None
    assert coerced.solution == "Using the chain rule, the derivative is 2x."
    assert len(coerced.steps) == 1
    assert coerced.steps[0].text == coerced.solution
    assert coerced.finalAnswer == "2x"


def test_solver_output_synthesizes_when_solution_empty():
    coerced = solver_output_to_question_solution(
        SolverOutput(solution="  ", finalAnswer="42", keyIdea="Use Pythagoras")
    )
    assert coerced is not None
    assert "42" in (coerced.solution or "")
    assert coerced.finalAnswer == "42"


def test_solver_output_returns_none_when_totally_empty():
    assert solver_output_to_question_solution(SolverOutput(solution="", finalAnswer=None, keyIdea=None)) is None


def test_coerce_synthesizes_when_steps_empty():
    coerced = coerce_question_solution(
        QuestionSolution(steps=[], finalAnswer="42", keyIdea="Use Pythagoras")
    )
    assert coerced is not None
    assert len(coerced.steps) == 2
    assert coerced.finalAnswer == "42"
    assert coerced.solution


def test_coerce_returns_none_when_totally_empty():
    assert coerce_question_solution(QuestionSolution(steps=[], finalAnswer=None, keyIdea=None)) is None


def test_coerce_keeps_existing_steps():
    coerced = coerce_question_solution(
        QuestionSolution(
            steps=[SolutionStep(id="s1", text="Work it out.")],
            finalAnswer="1",
            keyIdea=None,
        )
    )
    assert coerced is not None
    assert coerced.steps[0].text == "Work it out."
    assert coerced.solution == "Work it out."


def _minimal_setup(*, class_level: int | None = None, subject: str | None = None) -> QuestionOnlySetup:
    return QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber="1",
                questionLabel="Q1",
                question="What is 2+2?",
                confidence=1,
            )
        ],
        marks=[QuestionMarks(questionNumber="1", maxMarks=1)],
        classLevel=class_level,
        subject=subject,
    )


def test_solve_questions_salvages_empty_solution_with_final_answer():
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=SolverOutput(solution="", finalAnswer="4", keyIdea=None),
    ):
        items = asyncio.run(solve_questions(_minimal_setup()))
    assert len(items) == 1
    assert items[0].questionNumber == "1"
    assert items[0].steps
    assert items[0].steps[0].text == "4"
    assert items[0].solution == "4"


def test_solve_questions_retries_then_omits_totally_empty():
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=SolverOutput(solution="", finalAnswer=None, keyIdea=None),
    ) as mock_structured:
        items = asyncio.run(solve_questions(_minimal_setup()))
    assert items == []
    assert mock_structured.await_count == 2


def test_solver_prompt_includes_classroom_class_level():
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=SolverOutput(solution="2 + 2 = 4.", finalAnswer="4", keyIdea=None),
    ) as mock_structured:
        asyncio.run(solve_questions(_minimal_setup(class_level=12)))
    prompt = mock_structured.await_args_list[0].args[0]
    assert "Class 12 (NCERT) students" in prompt
    assert "Class 9-10 students" not in prompt


def test_solver_prompt_falls_back_when_class_level_missing():
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=SolverOutput(solution="2 + 2 = 4.", finalAnswer="4", keyIdea=None),
    ) as mock_structured:
        asyncio.run(solve_questions(_minimal_setup()))
    prompt = mock_structured.await_args_list[0].args[0]
    assert "Class 9-10 students (age 13-15)" in prompt
    assert "mathematics teacher" in prompt


def test_solver_prompt_uses_physics_pack_for_science_and_physics():
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=SolverOutput(
            solution="V = IR so I = 2 A.",
            finalAnswer="2 A",
            keyIdea="Ohm's law",
        ),
    ) as mock_structured:
        asyncio.run(solve_questions(_minimal_setup(class_level=10, subject="science")))
    prompt = mock_structured.await_args_list[0].args[0]
    assert "physics teacher" in prompt
    assert "SI unit" in prompt
    assert "Class 9–10 Science" in prompt or "Class 9-10 Science" in prompt
    assert "mathematics teacher" not in prompt


def test_solver_requests_both_alternatives_for_internal_choice():
    setup = QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber="31",
                questionLabel="Q31",
                question="Find the incomes.\nOR\nSolve the system graphically.",
                confidence=1,
                orBranches=[
                    OrBranch(label="A", text="Find the incomes."),
                    OrBranch(label="B", text="Solve the system graphically."),
                ],
            )
        ],
        marks=[QuestionMarks(questionNumber="31", maxMarks=5)],
    )
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=SolverOutput(
            solution="(A) ... (B) ...",
            finalAnswer="(A) Rs 45000 and Rs 36000; (B) x = 1, y = 1",
            keyIdea=None,
        ),
    ) as mock_structured:
        items = asyncio.run(solve_questions(setup))

    assert len(items) == 1
    prompt = mock_structured.await_args_list[0].args[0]
    assert "Solve BOTH alternatives" in prompt
    assert "continuous solution" in prompt
    assert "(A)" in prompt and "(B)" in prompt
    assert "{label_a}" not in prompt
    assert "Required sub-parts" not in prompt
    assert mock_structured.await_count == 1


def test_solver_prompt_has_no_internal_choice_addendum_for_plain_question():
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=SolverOutput(
            solution="2 + 2 = 4.",
            finalAnswer="4",
            keyIdea=None,
        ),
    ) as mock_structured:
        asyncio.run(solve_questions(_minimal_setup()))
    prompt = mock_structured.await_args_list[0].args[0]
    assert "Solve BOTH alternatives" not in prompt
    assert "Required sub-parts" not in prompt
    assert "This is a proof" not in prompt


_DIGIT_ARRANGEMENT_STEM = (
    "Using the digits 3, 5, 7, 9 without repetition, find:\n"
    "(a) the largest number formed\n"
    "(b) the smallest number formed\n"
    "(c) the difference of the two numbers"
)

_Q10_ASSEMBLED_STEM = (
    "Use the digits 3, 5, 7, 9 only once.\n"
    "(a) Make the largest number\n"
    "(b) Make the smallest number\n"
    "(c) Find the difference of the two numbers"
)


def test_required_subpart_labels_digit_arrangement():
    assert required_subpart_labels(_DIGIT_ARRANGEMENT_STEM) == ["a", "b", "c"]
    assert required_subpart_labels(_Q10_ASSEMBLED_STEM) == ["a", "b", "c"]


def test_required_subpart_labels_skips_mcq_options():
    stem = (
        "The value of 2 + 2 is:\n"
        "(A) 1\n"
        "(B) 2\n"
        "(C) 3\n"
        "(D) 4"
    )
    assert required_subpart_labels(stem) == []


def test_required_subpart_labels_ignores_algebra_parens():
    assert required_subpart_labels(r"Expand \((a+b)^2\).") == []


def test_required_subpart_labels_three_capital_parts():
    stem = (
        "Using the digits 3, 5, 7, 9 without repetition, find:\n"
        "(A) the largest number\n"
        "(B) the smallest number\n"
        "(C) their difference"
    )
    assert required_subpart_labels(stem) == ["a", "b", "c"]


def test_required_subpart_labels_two_capitals_are_not_required_parts():
    stem = "(A) Find the incomes.\n(B) Solve the system graphically."
    assert required_subpart_labels(stem) == []


def test_prove_that_is_proof_not_unlabeled_multipart():
    stem = "Prove that the sum of two odd numbers is even."
    assert is_proof_question(stem)
    assert required_subpart_labels(stem) == []


def test_mixed_proof_and_numeric_follow_up_is_multipart():
    stem = (
        "(a) Prove that AB/DE = AP/DQ.\n"
        "(b) Hence find k."
    )
    assert is_proof_question(stem)
    assert required_subpart_labels(stem) == ["a", "b"]


_Q5_MCQ_STEM = (
    "The best estimate for the number of pages in a Class 6 textbook is:\n"
    "(A) 20\n"
    "(B) 200\n"
    "(C) 2,000\n"
    "(D) 20,000"
)


def test_parse_mcq_choices_q5_pages_estimate():
    choices = parse_mcq_choices(_Q5_MCQ_STEM)
    assert [(label, text) for label, text in choices] == [
        ("A", "20"),
        ("B", "200"),
        ("C", "2,000"),
        ("D", "20,000"),
    ]
    assert parse_mcq_choices(_Q10_ASSEMBLED_STEM) == []
    assert not final_answer_matches_choice("300", choices)
    assert final_answer_matches_choice("(B) 200", choices)
    assert final_answer_matches_choice("200", choices)
    assert final_answer_matches_choice("2,000", choices)
    assert final_answer_matches_choice("B", choices)


def test_parse_mcq_choices_qquad_separated():
    stem = (
        "The value of 2 + 2 is: "
        "(A) 1 \\qquad (B) 2 \\qquad (C) 3 \\qquad (D) 4"
    )
    choices = parse_mcq_choices(stem)
    assert [label for label, _ in choices] == ["A", "B", "C", "D"]
    assert final_answer_matches_choice("(C) 3", choices)


def test_solve_questions_retries_when_mcq_final_answer_not_a_printed_option():
    first = SolverOutput(
        solution="Round 268 pages to the nearest hundred to get 300.",
        finalAnswer="300",
        keyIdea="Nearest hundred",
    )
    second = SolverOutput(
        solution="Among 20, 200, 2,000 and 20,000, the best estimate is 200.",
        finalAnswer="(B) 200",
        keyIdea="Order of magnitude",
    )
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        side_effect=[first, second],
    ) as mock_structured:
        items = asyncio.run(
            solve_questions(_setup_with_question("5", _Q5_MCQ_STEM, max_marks=1))
        )

    assert mock_structured.await_count == 2
    assert items[0].finalAnswer == "(B) 200"
    first_prompt = mock_structured.await_args_list[0].args[0]
    retry_prompt = mock_structured.await_args_list[1].args[0]
    assert "This is an MCQ" in first_prompt
    assert "(B) 200" in first_prompt
    assert "Required sub-parts" not in first_prompt
    assert "not among the printed options" in retry_prompt
    assert "(A) 20" in retry_prompt


def _setup_with_question(number: str, question: str, *, max_marks: float = 3) -> QuestionOnlySetup:
    return QuestionOnlySetup(
        questions=[
            ExtractedQuestion(
                questionNumber=number,
                questionLabel=f"Q{number}",
                question=question,
                confidence=1,
            )
        ],
        marks=[QuestionMarks(questionNumber=number, maxMarks=max_marks)],
    )


def test_solve_questions_retries_when_final_answer_missing_subpart_labels():
    first = SolverOutput(
        solution="The digits can be arranged in 3×3! = 18 ways.",
        finalAnswer="18",
        keyIdea="Permutations",
    )
    second = SolverOutput(
        solution="Arrange the digits in descending and ascending order.",
        finalAnswer="(a) 9753; (b) 3579; (c) 6174",
        keyIdea="Place value / ordering digits",
    )
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        side_effect=[first, second],
    ) as mock_structured:
        items = asyncio.run(
            solve_questions(_setup_with_question("10", _Q10_ASSEMBLED_STEM))
        )

    assert mock_structured.await_count == 2
    assert items[0].finalAnswer == "(a) 9753; (b) 3579; (c) 6174"
    first_prompt = mock_structured.await_args_list[0].args[0]
    retry_prompt = mock_structured.await_args_list[1].args[0]
    assert "Required sub-parts" in first_prompt
    assert "Solve THIS stem only" in first_prompt
    assert "(a) Make the largest number" in first_prompt
    assert "This is an MCQ" not in first_prompt
    assert "omitted the required sub-part labels" in retry_prompt
    assert "not among the printed options" not in retry_prompt
    assert "4!" in retry_prompt or "permutation" in retry_prompt.lower()


def test_solve_questions_does_not_retry_labeled_multipart_final_answer():
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=SolverOutput(
            solution="Largest 9753, smallest 3579, difference 6174.",
            finalAnswer="(a) 9753; (b) 3579; (c) 6174",
            keyIdea="Place value",
        ),
    ) as mock_structured:
        items = asyncio.run(
            solve_questions(_setup_with_question("10", _DIGIT_ARRANGEMENT_STEM))
        )
    assert mock_structured.await_count == 1
    assert items[0].finalAnswer == "(a) 9753; (b) 3579; (c) 6174"


def test_prove_that_does_not_retry_unlabeled_final_answer():
    stem = "Prove that the sum of two odd numbers is even."
    with patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=SolverOutput(
            solution="An odd number is 2k+1. The sum is 2(k+m+1), hence even.",
            finalAnswer="Hence proved",
            keyIdea="Parity",
        ),
    ) as mock_structured:
        items = asyncio.run(solve_questions(_setup_with_question("12", stem, max_marks=4)))

    assert mock_structured.await_count == 1
    assert items[0].finalAnswer == "Hence proved"
    prompt = mock_structured.await_args_list[0].args[0]
    assert "This is a proof" in prompt
    assert "Never put \"Hence proved\"" in prompt
    assert "Required sub-parts" not in prompt


def test_solve_questions_routes_structured_to_solver_deployment():
    with patch(
        "app.solver.solver_deployment",
        return_value=("gpt-5.4-mini", "2024-08-01-preview"),
    ), patch(
        "app.solver.structured",
        new_callable=AsyncMock,
        return_value=SolverOutput(solution="2 + 2 = 4.", finalAnswer="4", keyIdea=None),
    ) as mock_structured:
        asyncio.run(solve_questions(_minimal_setup()))

    kwargs = mock_structured.await_args.kwargs
    assert kwargs["deployment"] == "gpt-5.4-mini"
    assert kwargs["api_version"] == "2024-08-01-preview"
    assert mock_structured.await_args.args[1] is SolverOutput
