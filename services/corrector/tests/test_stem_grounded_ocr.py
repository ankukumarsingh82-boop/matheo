"""Stem-grounded answer-sheet OCR prompt + stem stripping."""

from __future__ import annotations

from app.ocr import (
    apply_ocr_reasoning,
    build_answer_sheet_ocr_prompt,
    next_ocr_reasoning_fallback,
    ocr_request_timeout,
    question_stems_for_ocr,
    reasoning_effort_for_ocr,
)
from app.prompts import STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
from app.fidelity_policy import FIDELITY_POLICY_PROMPT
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
    assert "FRACTION BARS" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "vinculum" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert r"\frac{2x+5}{10}" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert r"\frac{2x}{10}+5" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert r"\frac{2-(x^{2}-1)^{2}}{2}" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert r"2-\frac{(x^{2}-1)^{2}}{2}" in STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT


def test_fraction_bar_grouping_is_ocr_only_not_extract_policy():
    assert "FRACTION BARS" not in FIDELITY_POLICY_PROMPT
    assert r"\frac{2x+5}{10}" not in FIDELITY_POLICY_PROMPT
    assert r"\frac{2-(x^{2}-1)^{2}}{2}" not in FIDELITY_POLICY_PROMPT
    assert r"2-\frac{(x^{2}-1)^{2}}{2}" not in FIDELITY_POLICY_PROMPT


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


def test_question_stems_for_ocr_strips_diagram_caption_field():
    stems = question_stems_for_ocr(
        [
            {
                "questionNumber": "4",
                "questionLabel": "Q4",
                "question": "Name the line segments in Figure.",
                "diagramCaption": (
                    "The figure shows one broken polyline made of four "
                    "connected line segments."
                ),
                "confidence": 1,
            }
        ]
    )
    assert stems == [
        {
            "questionNumber": "4",
            "questionLabel": "Q4",
            "question": "Name the line segments in Figure.",
        }
    ]
    assert "broken polyline" not in str(stems)
    prompt = build_answer_sheet_ocr_prompt(stems)
    assert "Name the line segments in Figure." in prompt
    assert "connected line segments" not in prompt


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


def test_answer_sheet_ocr_defaults_to_medium_reasoning(monkeypatch):
    monkeypatch.delenv("MATH_OCR_REASONING_EFFORT", raising=False)
    assert reasoning_effort_for_ocr("answer_sheet") == "medium"
    assert reasoning_effort_for_ocr("default") is None
    assert reasoning_effort_for_ocr("answer_sheet", override="none") is None
    monkeypatch.setenv("MATH_OCR_REASONING_EFFORT", "low")
    assert reasoning_effort_for_ocr("answer_sheet") == "low"


def test_ocr_reasoning_fallback_ladder():
    assert next_ocr_reasoning_fallback("medium") == (True, "low")
    assert next_ocr_reasoning_fallback("low") == (True, None)
    assert next_ocr_reasoning_fallback(None) == (False, None)


def test_read_timeout_drops_reasoning_effort(monkeypatch):
    """httpx.ReadTimeout on medium should drop to low, not retry medium 3x."""
    import asyncio

    import httpx

    import app.ocr as ocr_module
    from app.ocr import ocr_single_file
    from app.schemas import UploadFileMeta

    sent_bodies: list[str | None] = []
    calls = {"n": 0}

    class _FakeResponse:
        status_code = 200
        headers: dict = {}

        def raise_for_status(self):
            pass

        def json(self):
            return {
                "output": [
                    {
                        "type": "message",
                        "content": [
                            {
                                "type": "output_text",
                                "text": '{"text": "ok", "latex": "", "confidence": 0.9}',
                            }
                        ],
                    }
                ]
            }

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def post(self, url, headers=None, json=None, timeout=None):
            calls["n"] += 1
            sent_bodies.append((json or {}).get("reasoning", {}).get("effort"))
            if calls["n"] == 1:
                raise httpx.ReadTimeout("read timed out")
            return _FakeResponse()

    monkeypatch.setattr(ocr_module.httpx, "AsyncClient", _FakeClient)
    monkeypatch.setattr(
        ocr_module,
        "get_ocr_config",
        lambda: {
            "endpoint": "https://example.test",
            "api_version": "v1",
            "deployment": "gpt-test",
            "api_key": "k",
            "timeout_ms": 60_000,
        },
    )
    monkeypatch.setattr(ocr_module, "write_trace", lambda *a, **k: None)
    file = UploadFileMeta(filename="sheet.png", content_type="image/png", data=b"x")
    asyncio.run(ocr_single_file(file, reasoning_effort="medium"))
    assert calls["n"] == 2
    assert sent_bodies == ["medium", "low"]


def test_apply_ocr_reasoning_caps_output_tokens(monkeypatch):
    monkeypatch.delenv("MATH_OCR_MAX_OUTPUT_TOKENS", raising=False)
    body: dict = {}
    apply_ocr_reasoning(body, "medium")
    assert body["reasoning"] == {"effort": "medium"}
    assert body["max_output_tokens"] == 16384
    apply_ocr_reasoning(body, None)
    assert "reasoning" not in body
    assert "max_output_tokens" not in body


def test_ocr_reasoning_uses_shorter_read_timeout(monkeypatch):
    monkeypatch.delenv("MATH_OCR_REASONING_TIMEOUT_MS", raising=False)
    config = {"timeout_ms": 600_000}
    reasoning = ocr_request_timeout(config, reasoning=True)
    plain = ocr_request_timeout(config, reasoning=False)
    assert reasoning.read == 120.0
    assert plain.read == 600.0


def test_stem_grounded_prompt_marks_crossed_out_instead_of_dropping():
    prompt = STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT
    assert "[STRIKE]" in prompt
    assert "[ENDSTRIKE]" in prompt
    assert "Ans 1 [STRIKE]123[ENDSTRIKE] 242" in prompt
    assert "[STRIKE]Ans 3 4,000[ENDSTRIKE]" in prompt
    assert "Ans 3 5,000" in prompt
    assert "fraction bar, not a cancellation" in prompt
    assert "a rewrite is not a duplicate" in prompt
    assert "Never output only the struck value" in prompt
    assert "Never write [/STRIKE]" in prompt
    assert "at the end of that line" not in prompt
    # The old lossy instruction must be gone.
    assert "include only the replacement" not in prompt
    assert "Ignore clearly crossed-out, cancelled, or struck-through work." not in prompt
