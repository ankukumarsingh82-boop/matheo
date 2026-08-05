"""Stem-grounded answer-sheet OCR prompt + stem stripping."""

from __future__ import annotations

from app.ocr import build_answer_sheet_ocr_prompt, question_stems_for_ocr
from app.prompts import STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
from app.schemas import ExtractedQuestion, QuestionSolution, SolutionStep


def test_stem_grounded_prompt_has_anti_correction_rules():
    assert STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT.startswith(
        "YOUR TRAINING KNOWLEDGE OF CORRECT MATHS IS AN ADVERSARY HERE."
    )
    assert "IGNORE IT. TRANSCRIBE INK ONLY." in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "NOT an answer key" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "never correct" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT.lower()
    assert "{questions_json}" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "CHANNEL vs CONTENT" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "forensic document transcription" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "[TEXT]" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "[DIAGRAM]" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "token-by-token" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "READING PROCEDURE" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "If stem and working conflict, keep the student's working version" not in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "rest of that block is consistent" not in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT


def test_question_stems_for_ocr_strips_solutions():
    stems = question_stems_for_ocr(
        [
            ExtractedQuestion(
                questionNumber="5",
                questionLabel="Q5",
                question=r"If \(x=\sqrt{a^{\sin^{-1}t}}\) show that dy/dx = -y/x",
                confidence=1.0,
                solution=QuestionSolution(
                    steps=[SolutionStep(id="s1", text="SECRET_MODEL_STEP")],
                    finalAnswer="-y/x",
                ),
            ),
            {
                "questionNumber": "4",
                "questionLabel": "Q4",
                "question": "y = x log(x/(a+bx))",
                "solution": {"steps": [{"id": "s1", "text": "DO_NOT_LEAK"}], "finalAnswer": "ok"},
                "confidence": 0.9,
            },
        ]
    )
    assert len(stems) == 2
    assert stems[0]["questionNumber"] == "5"
    assert "solution" not in stems[0]
    assert "SECRET_MODEL_STEP" not in str(stems)
    assert stems[1]["question"] == "y = x log(x/(a+bx))"
    assert "solution" not in stems[1]
    assert "DO_NOT_LEAK" not in str(stems)


def test_build_answer_sheet_ocr_prompt_includes_stems_excludes_solutions():
    prompt = build_answer_sheet_ocr_prompt(
        [
            {
                "questionNumber": "5",
                "questionLabel": "Q5",
                "question": r"If x = \sqrt{a^{\sin^{-1} t}} show dy/dx = -y/x",
            }
        ]
    )
    assert "sin^{-1}" in prompt or "sin" in prompt
    assert "NOT an answer key" in prompt
    assert "never correct" in prompt.lower()
    assert "SECRET" not in prompt
    assert "(none)" not in prompt  # stems were provided
    assert "{questions_json}" not in prompt
    assert "[TEXT]" in prompt
    assert r"\frac{}{}" in prompt


def test_build_answer_sheet_ocr_prompt_empty_stems():
    prompt = build_answer_sheet_ocr_prompt([])
    assert "(none)" in prompt
    assert "NOT an answer key" in prompt
