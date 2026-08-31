from app.ocr import _prompt_for_document_type, build_answer_sheet_ocr_prompt
from app.prompt_pack import MATH_PACK, PHYSICS_PACK, prompts_for
from app.subject import corrector_subject, normalize_subject


def test_normalize_subject_aliases():
    assert normalize_subject("Maths") == "math"
    assert normalize_subject("Mathematics") == "math"
    assert normalize_subject("SCIENCE") == "science"
    assert normalize_subject("physics") == "physics"
    assert normalize_subject("") is None
    assert normalize_subject("history") is None


def test_corrector_subject_maps_science_to_physics_pack():
    assert corrector_subject("physics") == "physics"
    assert corrector_subject("science") == "physics"
    assert corrector_subject("SCIENCE") == "physics"
    assert corrector_subject("math") == "math"
    assert corrector_subject("Mathematics") == "math"
    assert corrector_subject(None) == "math"
    assert corrector_subject("history") == "math"


def test_prompts_for_keeps_maths_pack_by_default():
    math_pack = prompts_for(None)
    assert "math image" in math_pack.ocr
    assert "CBSE maths question paper" in math_pack.question_extract
    assert "mathematics teacher" in math_pack.solver
    assert "maths question-paper figure" in math_pack.describe
    assert math_pack is prompts_for("math")
    assert "CBSE Mathematics answer sheet" in math_pack.answer_sheet_ocr
    assert "CBSE maths answer sheet" in math_pack.answer_extract
    assert "mathematics examiner" in math_pack.method_align
    assert "mathematics examiner" in math_pack.ai_marking


def test_prompts_for_selects_physics_pack_for_science_and_physics():
    physics = prompts_for("physics")
    science = prompts_for("science")
    assert physics is PHYSICS_PACK
    assert science is PHYSICS_PACK
    assert "physics question paper" in physics.ocr.lower()
    assert "SI units" in physics.ocr
    assert "CBSE physics question paper" in physics.question_extract
    assert "physics teacher" in physics.solver
    assert "physics question-paper figure" in physics.describe
    assert "math image" not in physics.ocr
    assert "mathematics teacher" not in physics.solver
    assert "CORRECT PHYSICS" in physics.answer_sheet_ocr
    assert "Physics/Science answer sheet" in physics.answer_sheet_ocr
    assert "CBSE physics answer sheet" in physics.answer_extract
    assert "physics examiner" in physics.method_align
    assert "physics examiner" in physics.ai_marking
    assert "mathematics examiner" not in physics.method_align
    assert "mathematics examiner" not in physics.ai_marking
    assert "kirchhoff_loop" in physics.method_align
    assert "Do not mark this as if it were a mathematics paper" in physics.ai_marking


def test_question_paper_ocr_prompt_follows_subject():
    assert "math image" in _prompt_for_document_type("default")
    assert "physics question paper" in _prompt_for_document_type("default", subject="physics").lower()
    physics_sheet = _prompt_for_document_type("answer_sheet", subject="physics")
    maths_sheet = _prompt_for_document_type("answer_sheet")
    assert "Physics/Science answer sheet" in physics_sheet
    assert "CORRECT PHYSICS" in physics_sheet
    assert "CBSE Mathematics answer sheet" in maths_sheet
    assert "CORRECT MATHS" in maths_sheet
    assert "physics question paper" not in physics_sheet.lower()


def test_homework_prompt_contracts_stay_in_sync():
    for pack in (MATH_PACK, PHYSICS_PACK):
        assert "{questions_json}" in pack.answer_sheet_ocr
        assert "[STRIKE]" in pack.answer_sheet_ocr
        assert "[DIAGRAM]" in pack.answer_sheet_ocr
        assert "CHANNEL vs CONTENT" in pack.answer_sheet_ocr
        assert "{questions_json}" in pack.answer_extract
        assert "[STRIKE]" in pack.answer_extract
        assert "[DIAGRAM]" in pack.answer_extract
        assert "CHANNEL vs CONTENT" in pack.answer_extract
        assert "{class_level}" in pack.method_align
        assert "{max_marks}" in pack.method_align
        assert "multiple of 0.5" in pack.method_align
        assert "{class_level}" in pack.ai_marking
        assert "{student_work}" in pack.ai_marking
        assert "{student_answer}" in pack.ai_marking
        assert "0.5" in pack.ai_marking


def test_build_answer_sheet_ocr_prompt_follows_subject():
    physics = build_answer_sheet_ocr_prompt([{"questionNumber": "1", "question": "Find g"}], subject="physics")
    maths = build_answer_sheet_ocr_prompt([{"questionNumber": "1", "question": "Find x"}])
    assert "CORRECT PHYSICS" in physics
    assert "Find g" in physics
    assert "mathematics examiner" not in physics.lower()
    assert "CORRECT MATHS" in maths
    assert "Find x" in maths


def test_transcribe_prompts_keep_case_study_sub_mcq_rules_in_sync():
    for pack in (MATH_PACK, PHYSICS_PACK, prompts_for("math"), prompts_for("physics")):
        assert "Case-study sub-MCQs" in pack.question_transcribe
        assert "single letter A, B, C or D" in pack.question_transcribe
