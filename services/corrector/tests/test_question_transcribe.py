from __future__ import annotations

import asyncio

import httpx

from app.question_transcribe import (
    QuestionTranscription,
    crop_box_px,
    transcribe_one,
    transcribe_segments,
)
from app.segmenter import Segment


def test_crop_box_page2_geometry() -> None:
    # Inch-unit PDF page rasterized at 150 dpi: 8.5x11in -> 1275x1650 px.
    left, top, right, bottom = crop_box_px(
        y_start=3.1,
        y_end=5.4,
        page_width=8.5,
        page_height=11.0,
        px_width=1275,
        px_height=1650,
    )
    assert left == 0
    assert top == int((3.1 - 0.15) * 150)
    assert bottom == int((5.4 + 0.15) * 150)
    assert right == 1275


def test_crop_box_excludes_marks_band() -> None:
    _left, _top, right, _bottom = crop_box_px(
        y_start=3.1,
        y_end=5.4,
        page_width=8.5,
        page_height=11.0,
        px_width=1275,
        px_height=1650,
        marks_band=(6.1, 6.5),
    )
    assert right == int(6.1 * 150)
    assert right < 1275


def test_transcribe_concurrency_capped() -> None:
    in_flight = 0
    peak = 0

    async def fake_structured(*_args, **_kwargs):
        nonlocal in_flight, peak
        in_flight += 1
        peak = max(peak, in_flight)
        await asyncio.sleep(0.05)
        in_flight -= 1
        return QuestionTranscription(stem="ok", confidence=0.9)

    jobs = [
        (
            Segment(
                number=index,
                page_start=1,
                page_end=1,
                y_start=0,
                y_end=1,
                content_start=0,
                content_end=1,
            ),
            [{"mimeType": "image/png", "dataBase64": "abc"}],
        )
        for index in range(12)
    ]
    results = asyncio.run(
        transcribe_segments(jobs, structured_fn=fake_structured, concurrency=5)
    )
    assert len(results) == 12
    assert peak <= 5


def test_one_failure_does_not_abort_batch() -> None:
    async def fake_structured(*_args, **kwargs):
        label = kwargs.get("images") or []
        if label and label[0].get("dataBase64") == "fail":
            raise httpx.ConnectError("boom")
        return QuestionTranscription(stem="ok", confidence=0.9)

    jobs = [
        (
            Segment(number=1, page_start=1, page_end=1, y_start=0, y_end=1, content_start=0, content_end=1),
            [{"mimeType": "image/png", "dataBase64": "ok"}],
        ),
        (
            Segment(number=2, page_start=1, page_end=1, y_start=1, y_end=2, content_start=1, content_end=2),
            [{"mimeType": "image/png", "dataBase64": "fail"}],
        ),
        (
            Segment(number=3, page_start=1, page_end=1, y_start=2, y_end=3, content_start=2, content_end=3),
            [{"mimeType": "image/png", "dataBase64": "ok2"}],
        ),
    ]
    results = asyncio.run(
        transcribe_segments(jobs, structured_fn=fake_structured, concurrency=3)
    )
    assert results[0].stem == "ok"
    assert results[1].stem == ""
    assert results[1].confidence == 0
    assert any("transcription failed" in issue for issue in results[1].validationIssues)
    assert results[2].stem == "ok"


def test_expected_number_injected_into_prompt() -> None:
    captured: list[str] = []

    async def fake_structured(prompt, _schema, **_kwargs):
        captured.append(prompt)
        return QuestionTranscription(stem="ok", confidence=0.9, printedNumber=17)

    result = asyncio.run(
        transcribe_one(
            [{"mimeType": "image/png", "dataBase64": "abc"}],
            expected_number=17,
            structured_fn=fake_structured,
        )
    )
    assert result.stem == "ok"
    assert captured
    assert "question 17" in captured[0]


def test_crop_box_pixel_unit_page() -> None:
    # Image upload: DI reports pixels (960x1280) and the raster IS the image,
    # so scale is 1.0 and coordinates pass through (plus small margin).
    left, top, right, bottom = crop_box_px(
        y_start=96.0,
        y_end=151.0,
        page_width=960.0,
        page_height=1280.0,
        px_width=960,
        px_height=1280,
    )
    margin = (0.15 / 11.0) * 1280.0
    assert left == 0
    assert top == int(96.0 - margin)
    assert bottom == int(151.0 + margin)
    assert right == 960
    assert 0 <= top < bottom <= 1280


def test_crop_box_mixed_size_photo_pages() -> None:
    # Same DI coords, larger raster than DI page (e.g. DI downscaled): scale 2x.
    _left, top, _right, bottom = crop_box_px(
        y_start=100.0,
        y_end=200.0,
        page_width=960.0,
        page_height=1280.0,
        px_width=1920,
        px_height=2560,
    )
    margin = (0.15 / 11.0) * 1280.0
    assert top == int((100.0 - margin) * 2.0)
    assert bottom == int((200.0 + margin) * 2.0)


def test_transcribe_segments_skips_llm_on_empty_images() -> None:
    calls: list[int] = []

    async def fake_structured(*_args, **_kwargs):
        calls.append(1)
        return QuestionTranscription(stem="ok", confidence=0.9)

    jobs = [
        (
            Segment(number=1, page_start=1, page_end=1, y_start=0, y_end=1, content_start=0, content_end=1),
            [],
        ),
    ]
    results = asyncio.run(
        transcribe_segments(jobs, structured_fn=fake_structured, concurrency=1)
    )
    assert not calls
    assert results[0].stem == ""
    assert any("no crop image" in issue for issue in results[0].validationIssues)
