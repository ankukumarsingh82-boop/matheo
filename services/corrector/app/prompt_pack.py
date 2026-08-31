"""Select Maths vs Physics prompt strings. Pipeline code stays subject-blind."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from app import prompts, prompts_physics
from app.subject import corrector_subject


@dataclass(frozen=True)
class PromptPack:
    ocr: str
    question_extract: str
    validation: str
    question_transcribe: str
    solver: str
    describe: str
    describe_grounded: str
    answer_sheet_ocr: str
    answer_extract: str
    method_align: str
    ai_marking: str


def _math_pack() -> PromptPack:
    # Lazy: ai_marking → solver → prompt_pack, so do not import at module load.
    from app.ai_marking import AI_MARKING_PROMPT
    from app.answer_extractor import ANSWER_EXTRACT_PROMPT
    from app.method_align import METHOD_ALIGN_PROMPT

    return PromptPack(
        ocr=prompts.OCR_PROMPT,
        question_extract=prompts.QUESTION_EXTRACT_PROMPT,
        validation=prompts.VALIDATION_PROMPT,
        question_transcribe=prompts.QUESTION_TRANSCRIBE_PROMPT,
        solver=prompts.SOLVER_PROMPT,
        describe=prompts.DESCRIBE_PROMPT,
        describe_grounded=prompts.QUESTION_GROUNDED_DESCRIBE_PROMPT,
        answer_sheet_ocr=prompts.STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT,
        answer_extract=ANSWER_EXTRACT_PROMPT,
        method_align=METHOD_ALIGN_PROMPT,
        ai_marking=AI_MARKING_PROMPT,
    )


PHYSICS_PACK = PromptPack(
    ocr=prompts_physics.OCR_PROMPT,
    question_extract=prompts_physics.QUESTION_EXTRACT_PROMPT,
    validation=prompts_physics.VALIDATION_PROMPT,
    question_transcribe=prompts_physics.QUESTION_TRANSCRIBE_PROMPT,
    solver=prompts_physics.SOLVER_PROMPT,
    describe=prompts_physics.DESCRIBE_PROMPT,
    describe_grounded=prompts_physics.QUESTION_GROUNDED_DESCRIBE_PROMPT,
    answer_sheet_ocr=prompts_physics.STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT,
    answer_extract=prompts_physics.ANSWER_EXTRACT_PROMPT,
    method_align=prompts_physics.METHOD_ALIGN_PROMPT,
    ai_marking=prompts_physics.AI_MARKING_PROMPT,
)

_MATH_PACK: PromptPack | None = None


def prompts_for(subject: Optional[str] = None) -> PromptPack:
    global _MATH_PACK
    if corrector_subject(subject) == "physics":
        return PHYSICS_PACK
    if _MATH_PACK is None:
        _MATH_PACK = _math_pack()
    return _MATH_PACK


def __getattr__(name: str) -> PromptPack:
    if name == "MATH_PACK":
        return prompts_for("math")
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
