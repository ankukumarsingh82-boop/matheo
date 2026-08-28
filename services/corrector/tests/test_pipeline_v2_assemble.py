from __future__ import annotations

import asyncio
import io
import json

from PIL import Image

from app.azure_layout import LayoutDocumentResult, LayoutFigure, LayoutPageResult
from app.extract_v2 import (
    _raster_page,
    apply_layout_coverage,
    assemble_questions_v2,
    build_transcribe_jobs,
    recover_swallowed_questions,
    run_extract_questions_stream_v2,
    should_fallback_to_v1,
    transcription_to_question,
)
from app.question_transcribe import QuestionTranscription, TranscribeBranch, TranscribeSubPart
from app.schemas import ExtractedQuestion, QuestionSetupResult, UploadFileMeta
from app.segmenter import Segment


def _segment(number: int, *, flagged: bool = False) -> Segment:
    return Segment(
        number=number,
        page_start=1,
        page_end=1,
        y_start=float(number),
        y_end=float(number) + 0.8,
        content_start=number * 10,
        content_end=number * 10 + 8,
        flagged=flagged,
    )


def _transcription(number: int) -> QuestionTranscription:
    return QuestionTranscription(
        stem=f"Stem for question {number}",
        confidence=0.9,
        questionType="short_answer",
    )


def test_assemble_preserves_original_numbers_and_flags_gap() -> None:
    segments = [_segment(n, flagged=(n == 28)) for n in range(1, 39)]
    transcriptions = [_transcription(n) for n in range(1, 39)]
    questions = assemble_questions_v2(segments, transcriptions)
    assert len(questions) == 38
    assert [item.questionNumber for item in questions] == [str(n) for n in range(1, 39)]
    assert [item.originalQuestionNumber for item in questions] == [str(n) for n in range(1, 39)]
    q28 = questions[27]
    assert q28.originalQuestionNumber == "28"
    assert any("gap" in issue.lower() for issue in q28.validationIssues)


def test_or_fallback_from_stem_when_transcription_omits_branches() -> None:
    segment = _segment(23)
    stem = (
        "(a) Solve the following pair of equations algebraically : "
        "101x + 102y = 304 102x + 101y = 305 OR (b) In a pair of supplementary "
        "angles, the greater angle exceeds the smaller by 50°. Express the given "
        "situation as a system of linear equations in two variables and hence "
        "obtain the measure of each angle."
    )
    question = transcription_to_question(
        segment,
        QuestionTranscription(stem=stem, confidence=0.8, questionType="mcq"),
        marks=2,
        extra_issues=[],
    )
    assert question.orBranches is not None
    assert len(question.orBranches) == 2
    assert question.questionType != "mcq"
    assert question.marks == 2


def test_fallback_threshold() -> None:
    assert should_fallback_to_v1([]) is True
    many = [_segment(n) for n in range(1, 39)]
    assert should_fallback_to_v1(many) is False
    sparse = [_segment(n) for n in (1, 20, 38)]
    assert should_fallback_to_v1(sparse) is True


def test_v2_stream_emits_one_result(monkeypatch) -> None:
    segments = [_segment(n, flagged=(n == 28)) for n in range(1, 39)]
    transcriptions = [_transcription(n) for n in range(1, 39)]

    monkeypatch.setattr("app.extract_v2.layout_configured", lambda: True)
    monkeypatch.setattr(
        "app.extract_v2.split_pdf_into_pages",
        lambda upload: [upload],
    )

    async def fake_layout(_pages):
        return LayoutDocumentResult(pages=[], content="", figures=[], tables=[])

    monkeypatch.setattr("app.extract_v2.run_layout_pages", fake_layout)
    monkeypatch.setattr(
        "app.extract_v2.segment_document",
        lambda _layout: (segments, []),
    )
    monkeypatch.setattr("app.extract_v2.learn_marks_band", lambda _pages: None)
    monkeypatch.setattr(
        "app.extract_v2.extract_marks",
        lambda _segment, _band: (None, []),
    )
    monkeypatch.setattr("app.extract_v2.build_transcribe_jobs", lambda *a, **k: ([], {}))

    async def fake_transcribe(_jobs):
        return transcriptions

    monkeypatch.setattr("app.extract_v2.transcribe_segments", fake_transcribe)
    monkeypatch.setattr("app.extract_v2.bind_figures", lambda _s, _f: {n: [] for n in range(1, 39)})

    files = [UploadFileMeta(filename="paper.pdf", content_type="application/pdf", data=b"%PDF")]

    async def _run():
        events = []
        async for line in run_extract_questions_stream_v2(files):
            events.append(json.loads(line))
        return events

    events = asyncio.run(_run())
    results = [event for event in events if event.get("type") == "question_setup_result"]
    assert len(results) == 1
    assert events[-1]["type"] == "question_setup_result"
    data = QuestionSetupResult.model_validate(results[0]["data"])
    assert data.extractionPipeline == "layout-v2"
    assert len(data.questions) == 38
    assert data.questions[27].originalQuestionNumber == "28"
    assert any("gap" in issue.lower() for issue in data.questions[27].validationIssues)
    nodes = [event.get("node") for event in events if event.get("type") == "stage"]
    assert nodes[:2] == ["split_pages", "layout_detect"]
    assert "segment" in nodes
    assert "transcribe" in nodes
    assert "bind_figures" in nodes


def test_v2_falls_back_to_v1_when_too_few_segments(monkeypatch) -> None:
    monkeypatch.setattr("app.extract_v2.layout_configured", lambda: True)
    monkeypatch.setattr(
        "app.extract_v2.split_pdf_into_pages",
        lambda upload: [upload],
    )

    async def fake_layout(_pages):
        return LayoutDocumentResult(pages=[], content="", figures=[], tables=[])

    monkeypatch.setattr("app.extract_v2.run_layout_pages", fake_layout)
    monkeypatch.setattr("app.extract_v2.segment_document", lambda _layout: ([], []))

    async def fake_v1(_files):
        yield json.dumps(
            {
                "type": "question_setup_result",
                "data": {
                    "questions": [],
                    "questionPaperOcr": {"text": "v1"},
                    "pageAssets": [],
                    "extractionPipeline": "layout-v1",
                },
            }
        ) + "\n"

    monkeypatch.setattr("app.extract_v2.run_extract_questions_stream_v1", fake_v1)
    files = [UploadFileMeta(filename="paper.pdf", content_type="application/pdf", data=b"%PDF")]

    async def _run():
        events = []
        async for line in run_extract_questions_stream_v2(files):
            events.append(json.loads(line))
        return events

    events = asyncio.run(_run())
    results = [event for event in events if event.get("type") == "question_setup_result"]
    assert len(results) == 1
    assert results[0]["data"]["extractionPipeline"] == "layout-v1"


def test_extract_pipeline_flag_dispatches_v2(monkeypatch) -> None:
    import app.question_setup_pipeline as qsp

    monkeypatch.setenv("EXTRACT_PIPELINE", "layout-v2")
    called = {"v2": False}

    async def fake_v2(_files):
        called["v2"] = True
        yield json.dumps({"type": "question_setup_result", "data": {"questions": [], "questionPaperOcr": {"text": ""}}}) + "\n"

    monkeypatch.setattr("app.extract_v2.run_extract_questions_stream_v2", fake_v2)

    async def _run():
        events = []
        async for line in qsp.run_extract_questions_stream(
            [UploadFileMeta(filename="p.pdf", content_type="application/pdf", data=b"x")]
        ):
            events.append(line)
        return events

    asyncio.run(_run())
    assert called["v2"] is True


def test_empty_stem_with_or_branches_synthesizes_body() -> None:
    question = transcription_to_question(
        _segment(23),
        QuestionTranscription(
            stem="",
            confidence=0.8,
            orBranches=[
                TranscribeBranch(label="a", text="Solve the pair of equations."),
                TranscribeBranch(label="b", text="Find the angles."),
            ],
        ),
        marks=2,
        extra_issues=[],
    )
    assert question.question == "(a) Solve the pair of equations.\nOR\n(b) Find the angles."
    assert question.hasInternalChoice is True
    assert question.orBranches is not None
    assert len(question.orBranches) == 2


def test_empty_stem_with_subparts_synthesizes_body() -> None:
    question = transcription_to_question(
        _segment(22),
        QuestionTranscription(
            stem="",
            confidence=0.8,
            subParts=[
                TranscribeSubPart(label="i", text="a prime number"),
                TranscribeSubPart(label="ii", text="a perfect square"),
            ],
        ),
        marks=2,
        extra_issues=[],
    )
    assert "(i) a prime number" in question.question
    assert "(ii) a perfect square" in question.question


def test_printed_number_fills_hole() -> None:
    segments = [_segment(31), _segment(33)]
    transcriptions = [
        QuestionTranscription(stem="Q31 stem", confidence=0.9, printedNumber=31),
        QuestionTranscription(stem="actually printed 32", confidence=0.9, printedNumber=32),
    ]
    questions = assemble_questions_v2(segments, transcriptions)
    assert questions[0].originalQuestionNumber == "31"
    assert questions[1].originalQuestionNumber == "32"
    assert not any("verify numbering" in issue for issue in questions[1].validationIssues)


def test_printed_number_claimed_flags_instead_of_relabel() -> None:
    segments = [_segment(31), _segment(32)]
    transcriptions = [
        QuestionTranscription(stem="a", confidence=0.9, printedNumber=31),
        QuestionTranscription(stem="b", confidence=0.9, printedNumber=31),
    ]
    questions = assemble_questions_v2(segments, transcriptions)
    assert questions[1].originalQuestionNumber == "32"
    assert "could not be extracted" in questions[1].question
    assert questions[1].options is None
    assert questions[1].orBranches is None
    assert questions[1].subQuestions is None
    assert any("question 31" in issue for issue in questions[1].validationIssues)


def test_confirmed_duplicate_demoted_to_placeholder() -> None:
    segments = [_segment(6), _segment(11)]
    transcriptions = [
        QuestionTranscription(
            stem="In the adjoining figure, PA and PB are tangents",
            confidence=0.9,
            printedNumber=11,
        ),
        QuestionTranscription(
            stem="Real question 11 stem",
            confidence=0.9,
            printedNumber=11,
        ),
    ]
    questions = assemble_questions_v2(segments, transcriptions)
    q6 = next(item for item in questions if item.originalQuestionNumber == "6")
    q11 = next(item for item in questions if item.originalQuestionNumber == "11")
    assert "could not be extracted" in q6.question
    assert q6.options is None
    assert q6.orBranches is None
    assert q6.subQuestions is None
    assert any("question 11" in issue for issue in q6.validationIssues)
    assert q11.question == "Real question 11 stem"


def test_contains_other_question_triggers_single_retry() -> None:
    calls: list[int | None] = []

    async def fake_transcribe_one(images, *, expected_number=None, **_kwargs):
        calls.append(expected_number)
        return QuestionTranscription(
            stem=f"Recovered question {expected_number}",
            confidence=0.8,
            printedNumber=expected_number,
        )

    segments = [_segment(31), _segment(33)]
    transcriptions = [
        QuestionTranscription(
            stem="31 plus swallowed 32",
            confidence=0.8,
            printedNumber=31,
            containsOtherQuestionStart=True,
        ),
        QuestionTranscription(stem="33", confidence=0.8, printedNumber=33),
    ]
    jobs = [
        (segments[0], [{"mimeType": "image/png", "dataBase64": "x"}]),
        (segments[1], [{"mimeType": "image/png", "dataBase64": "y"}]),
    ]
    merged_segments, merged_transcriptions = asyncio.run(
        recover_swallowed_questions(
            jobs,
            segments,
            transcriptions,
            transcribe_one_fn=fake_transcribe_one,
        )
    )
    assert calls == [32]
    assert [segment.number for segment in merged_segments] == [31, 32, 33]
    recovered = merged_transcriptions[1]
    assert recovered.stem == "Recovered question 32"
    assert any("Recovered from a crop" in issue for issue in recovered.validationIssues)
    assembled = assemble_questions_v2(merged_segments, merged_transcriptions)
    assert [item.originalQuestionNumber for item in assembled] == ["31", "32", "33"]


def test_recovery_discarded_when_printed_number_mismatch() -> None:
    calls: list[int | None] = []

    async def fake_transcribe_one(images, *, expected_number=None, **_kwargs):
        calls.append(expected_number)
        return QuestionTranscription(
            stem="This crop is actually question 11",
            confidence=0.8,
            printedNumber=11,
        )

    segments = [_segment(5), _segment(7)]
    transcriptions = [
        QuestionTranscription(
            stem="5 plus something",
            confidence=0.8,
            printedNumber=5,
            containsOtherQuestionStart=True,
        ),
        QuestionTranscription(stem="7", confidence=0.8, printedNumber=7),
    ]
    jobs = [
        (segments[0], [{"mimeType": "image/png", "dataBase64": "x"}]),
        (segments[1], [{"mimeType": "image/png", "dataBase64": "y"}]),
    ]
    merged_segments, merged_transcriptions = asyncio.run(
        recover_swallowed_questions(
            jobs,
            segments,
            transcriptions,
            transcribe_one_fn=fake_transcribe_one,
        )
    )
    assert calls == [6]
    assert [segment.number for segment in merged_segments] == [5, 7]
    assert [item.stem for item in merged_transcriptions] == [item.stem for item in transcriptions]


def test_recovery_not_attempted_for_nonadjacent_gap() -> None:
    calls: list[int | None] = []

    async def fake_transcribe_one(images, *, expected_number=None, **_kwargs):
        calls.append(expected_number)
        return QuestionTranscription(
            stem="should not happen",
            confidence=0.8,
            printedNumber=expected_number,
        )

    segments = [_segment(2), _segment(10), _segment(11)]
    transcriptions = [
        QuestionTranscription(stem="2", confidence=0.8, printedNumber=2),
        QuestionTranscription(
            stem="10",
            confidence=0.8,
            printedNumber=10,
            containsOtherQuestionStart=True,
        ),
        QuestionTranscription(stem="11", confidence=0.8, printedNumber=11),
    ]
    jobs = [(segment, [{"mimeType": "image/png", "dataBase64": "x"}]) for segment in segments]
    merged_segments, _merged = asyncio.run(
        recover_swallowed_questions(
            jobs,
            segments,
            transcriptions,
            transcribe_one_fn=fake_transcribe_one,
        )
    )
    assert calls == []
    assert [segment.number for segment in merged_segments] == [2, 10, 11]


def _png_bytes(width: int, height: int) -> bytes:
    image = Image.new("RGB", (width, height), color=(255, 255, 255))
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


def test_build_transcribe_jobs_image_upload_produces_crops() -> None:
    files = [
        UploadFileMeta(
            filename="page1.png",
            content_type="image/png",
            data=_png_bytes(960, 1280),
        )
    ]
    segments = [
        Segment(
            number=1,
            page_start=1,
            page_end=1,
            y_start=96.0,
            y_end=151.0,
            content_start=0,
            content_end=1,
            page_width=960.0,
            page_height=1280.0,
        )
    ]
    jobs, page_pngs = build_transcribe_jobs(
        segments, files, None, raster_fn=_raster_page,
        page_dims={1: (960.0, 1280.0)},
    )
    assert 1 in page_pngs
    assert len(jobs) == 1
    _segment, images = jobs[0]
    assert len(images) == 1
    assert images[0]["mimeType"] == "image/png"
    assert images[0]["dataBase64"]


def test_transcription_to_question_falls_back_to_ocr_lines() -> None:
    segment = Segment(
        number=2,
        page_start=1,
        page_end=1,
        y_start=151.0,
        y_end=204.0,
        content_start=0,
        content_end=1,
        lines=[
            {"content": "2. Can you think of pictorial ways to"},
            {"content": "visualise the sequence of Powers of 2?"},
        ],
    )
    empty = QuestionTranscription(
        stem="", confidence=0.0, validationIssues=["no crop image available"]
    )
    question = transcription_to_question(segment, empty, marks=None, extra_issues=[])
    assert "pictorial ways" in question.question
    assert not question.question.lstrip().startswith("2.")
    assert any("recovered from layout OCR" in issue for issue in question.validationIssues)


def test_transcription_to_question_stays_empty_without_lines() -> None:
    segment = Segment(
        number=3, page_start=1, page_end=1, y_start=0, y_end=1,
        content_start=0, content_end=1, lines=[],
    )
    empty = QuestionTranscription(stem="", confidence=0.0, validationIssues=[])
    question = transcription_to_question(segment, empty, marks=None, extra_issues=[])
    assert question.question == ""


def test_v2_coverage_recovers_missing_24_from_layout_text() -> None:
    segments = [_segment(23), _segment(25)]
    transcriptions = [
        QuestionTranscription(stem="If AP and DQ are medians", confidence=0.9, printedNumber=23),
        QuestionTranscription(stem="A triangle ABC is drawn to circumscribe a circle", confidence=0.9, printedNumber=25),
    ]
    questions = assemble_questions_v2(segments, transcriptions)
    layout = LayoutDocumentResult(
        pages=[
            LayoutPageResult(
                page=1,
                width=8.5,
                height=11.0,
                text=(
                    "23. If AP and DQ are medians of triangles ABC and DEF.\n"
                    "24 (A) A horse, a cow and a goat are tied, each by ropes of "
                    "length seven metres at the vertices of a triangular field. "
                    "Find the area of the field that cannot be grazed by the animals.\n"
                    "OR\n"
                    "(B) Find the area of the major segment of a circle of radius seven centimetres.\n"
                    "25. A triangle ABC is drawn to circumscribe a circle of radius four centimetres.\n"
                ),
                lines=[],
            )
        ],
        content=(
            "23. If AP and DQ are medians of triangles ABC and DEF.\n"
            "24 (A) A horse, a cow and a goat are tied, each by ropes of "
            "length seven metres at the vertices of a triangular field. "
            "Find the area of the field that cannot be grazed by the animals.\n"
            "OR\n"
            "(B) Find the area of the major segment of a circle of radius seven centimetres.\n"
            "25. A triangle ABC is drawn to circumscribe a circle of radius four centimetres.\n"
        ),
        figures=[],
        tables=[],
    )
    recovered = apply_layout_coverage(questions, layout)
    numbers = [item.originalQuestionNumber for item in recovered]
    assert "24" in numbers
    q24 = next(item for item in recovered if item.originalQuestionNumber == "24")
    assert "horse" in q24.question.lower()
    assert any("Recovered from OCR" in issue for issue in q24.validationIssues)


def test_coverage_falls_back_to_lines_when_linearized_is_only_fig_tokens() -> None:
    questions = [
        ExtractedQuestion(
            questionNumber="11",
            originalQuestionNumber="11",
            questionLabel="Q11",
            question="In the adjoining figure, PA and PB are tangents to a circle.",
            confidence=0.9,
        )
    ]
    layout = LayoutDocumentResult(
        pages=[
            LayoutPageResult(
                page=1,
                width=8.5,
                height=11.0,
                text="",
                lines=[
                    {
                        "content": (
                            "1. The system of equations x + 5 = 0 and 2x - 1 = 0 has "
                            "a unique solution in this paper."
                        ),
                        "polygon": [0.85, 1.0, 6.0, 1.0, 6.0, 1.2, 0.85, 1.2],
                    },
                    {
                        "content": (
                            "11. In the adjoining figure, PA and PB are tangents to a circle "
                            "with centre O such that angle P is 90 degrees."
                        ),
                        "polygon": [0.85, 3.0, 6.0, 3.0, 6.0, 3.2, 0.85, 3.2],
                    },
                ],
            )
        ],
        content="",
        figures=[
            LayoutFigure(id="1", page=1, polygon=[1.0, 4.0, 3.0, 4.0, 3.0, 5.0, 1.0, 5.0]),
        ],
        tables=[],
    )
    recovered = apply_layout_coverage(questions, layout)
    numbers = [item.originalQuestionNumber for item in recovered]
    assert "1" in numbers
    assert "11" in numbers