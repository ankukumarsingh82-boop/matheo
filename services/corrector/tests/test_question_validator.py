"""Tests for original question number preservation after renumbering."""

import asyncio

from app.question_extractor import validate_extracted_questions
from app.schemas import ExtractedQuestion


def test_validate_preserves_original_question_number(monkeypatch):
    items = [
        ExtractedQuestion(
            questionNumber="11(a)",
            questionLabel="Q11(a)",
            question="Prove identity",
            confidence=0.9,
        )
    ]

    async def fake_structured(_prompt, schema):
        return schema(
            items=[
                ExtractedQuestion(
                    questionNumber="11(a)",
                    originalQuestionNumber="11(a)",
                    questionLabel="Q11(a)",
                    question="Prove identity",
                    confidence=0.92,
                )
            ]
        )

    monkeypatch.setattr("app.question_extractor.structured", fake_structured)
    result = asyncio.run(validate_extracted_questions("Prove identity", items))
    assert result[0].originalQuestionNumber == "11(a)"
