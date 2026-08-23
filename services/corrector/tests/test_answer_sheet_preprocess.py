"""Tests for answer-sheet PDF expand + preprocess-before-OCR prepare step."""

from __future__ import annotations

import asyncio
import io
from unittest.mock import AsyncMock, patch

import cv2
import numpy as np
import pytest
from pypdf import PdfWriter

from app.answer_sheet_preprocess import prepare_answer_sheet_files_for_ocr
from app.image_preprocess import preprocess_student_image
from app.ocr import ocr_files
from app.pdf_utils import (
    PdfRasterizeEmptyError,
    iter_pdf_pages_as_png,
    pdf_render_scale,
    render_pdf_pages_to_png,
)
from app.schemas import OcrFileResult, UploadFileMeta


def _png_bytes(image: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", image)
    assert ok
    return buf.tobytes()


def _multi_page_pdf_bytes(page_count: int = 2) -> bytes:
    writer = PdfWriter()
    for _ in range(page_count):
        writer.add_blank_page(width=400, height=500)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_render_pdf_pages_to_png_multi_page():
    pdf = _multi_page_pdf_bytes(3)
    pages = render_pdf_pages_to_png(pdf, filename="answers.pdf")
    assert len(pages) == 3
    for index, page in enumerate(pages, start=1):
        assert page.content_type == "image/png"
        assert page.filename == f"answers-page-{index}.png"
        assert page.data.startswith(b"\x89PNG")


def test_render_pdf_pages_corrupt_returns_empty():
    assert render_pdf_pages_to_png(b"not-a-pdf", filename="bad.pdf") == []


def test_prepare_image_returns_preprocessed_png():
    page = np.full((600, 480, 3), 255, dtype=np.uint8)
    cv2.rectangle(page, (60, 80), (420, 100), (40, 40, 40), -1)
    upload = UploadFileMeta(
        filename="sheet.jpg",
        content_type="image/jpeg",
        data=_png_bytes(page),
    )
    prepared = asyncio.run(prepare_answer_sheet_files_for_ocr([upload], max_files=40))
    assert len(prepared) == 1
    assert prepared[0].content_type == "image/png"
    assert prepared[0].filename.endswith("-preprocessed.png")
    assert prepared[0].data.startswith(b"\x89PNG")
    assert prepared[0].data != upload.data


def test_prepare_pdf_expands_and_preprocesses():
    upload = UploadFileMeta(
        filename="packet.pdf",
        content_type="application/pdf",
        data=_multi_page_pdf_bytes(2),
    )
    prepared = asyncio.run(prepare_answer_sheet_files_for_ocr([upload], max_files=40))
    assert len(prepared) == 2
    for item in prepared:
        assert item.content_type == "image/png"
        assert item.data.startswith(b"\x89PNG")
        assert "preprocessed" in item.filename


def test_prepare_pdf_page_at_a_time_three_pages():
    upload = UploadFileMeta(
        filename="packet.pdf",
        content_type="application/pdf",
        data=_multi_page_pdf_bytes(3),
    )
    prepared = asyncio.run(prepare_answer_sheet_files_for_ocr([upload], max_files=40))
    assert len(prepared) == 3
    for index, item in enumerate(prepared, start=1):
        assert item.content_type == "image/png"
        assert item.data.startswith(b"\x89PNG")
        assert "preprocessed" in item.filename
        assert f"page-{index}" in item.filename


def test_iter_pdf_pages_yields_one_at_a_time():
    gen = iter_pdf_pages_as_png(_multi_page_pdf_bytes(3), filename="answers.pdf")
    first = next(gen)
    assert first.filename == "answers-page-1.png"
    rest = list(gen)
    assert [page.filename for page in rest] == [
        "answers-page-2.png",
        "answers-page-3.png",
    ]


def test_prepare_processes_one_page_before_the_next():
    in_flight: list[str] = []
    peak = 0

    def fake_iter(data, *, filename="document.pdf", dpi=150):  # noqa: ARG001
        nonlocal peak
        for index in range(1, 4):
            name = f"{filename.rsplit('.', 1)[0]}-page-{index}.png"
            meta = UploadFileMeta(
                filename=name,
                content_type="image/png",
                data=_png_bytes(np.full((600, 480, 3), 255, dtype=np.uint8)),
            )
            in_flight.append(name)
            peak = max(peak, len(in_flight))
            yield meta
            in_flight.remove(name)

    upload = UploadFileMeta(
        filename="packet.pdf",
        content_type="application/pdf",
        data=b"%PDF-placeholder",
    )
    with patch("app.answer_sheet_preprocess.iter_pdf_pages_as_png", fake_iter):
        prepared = asyncio.run(prepare_answer_sheet_files_for_ocr([upload], max_files=40))

    assert peak == 1
    assert len(prepared) == 3
    assert all("preprocessed" in item.filename for item in prepared)


def test_prepare_pdf_without_opencv_still_rasterizes():
    upload = UploadFileMeta(
        filename="packet.pdf",
        content_type="application/pdf",
        data=_multi_page_pdf_bytes(2),
    )
    with patch(
        "app.answer_sheet_preprocess._student_image_preprocessor",
        return_value=None,
    ):
        prepared = asyncio.run(prepare_answer_sheet_files_for_ocr([upload], max_files=40))
    assert len(prepared) == 2
    for item in prepared:
        assert item.content_type == "image/png"
        assert item.data.startswith(b"\x89PNG")
        assert "page-" in item.filename


def test_prepare_fail_open_on_corrupt_image():
    upload = UploadFileMeta(
        filename="broken.jpg",
        content_type="image/jpeg",
        data=b"not-an-image",
    )
    prepared = asyncio.run(prepare_answer_sheet_files_for_ocr([upload], max_files=40))
    assert len(prepared) == 1
    assert prepared[0] is upload or prepared[0].data == upload.data


def test_prepare_fail_open_on_corrupt_pdf():
    upload = UploadFileMeta(
        filename="broken.pdf",
        content_type="application/pdf",
        data=b"%PDF-not-really",
    )
    prepared = asyncio.run(prepare_answer_sheet_files_for_ocr([upload], max_files=40))
    assert len(prepared) == 1
    assert prepared[0].data == upload.data
    assert prepared[0].content_type == "application/pdf"


def test_prepare_respects_max_files():
    upload = UploadFileMeta(
        filename="big.pdf",
        content_type="application/pdf",
        data=_multi_page_pdf_bytes(3),
    )
    with pytest.raises(ValueError, match="maximum 2"):
        asyncio.run(prepare_answer_sheet_files_for_ocr([upload], max_files=2))


def test_ocr_files_answer_sheet_calls_prepare():
    upload = UploadFileMeta(
        filename="sheet.png",
        content_type="image/png",
        data=_png_bytes(np.full((100, 80, 3), 255, dtype=np.uint8)),
    )
    prepared = [
        UploadFileMeta(
            filename="sheet-preprocessed.png",
            content_type="image/png",
            data=b"\x89PNG\r\n\x1a\nprepared",
        )
    ]
    fake_ocr = OcrFileResult(text="Q1: 42", latex="", confidence=0.9)

    with (
        patch(
            "app.answer_sheet_preprocess.prepare_answer_sheet_files_for_ocr",
            new_callable=AsyncMock,
            return_value=prepared,
        ) as prepare_mock,
        patch(
            "app.ocr.ocr_single_file",
            new_callable=AsyncMock,
            return_value=fake_ocr,
        ) as ocr_mock,
    ):
        results, aggregate = asyncio.run(ocr_files([upload], document_type="answer_sheet"))

    prepare_mock.assert_awaited_once()
    ocr_mock.assert_awaited_once()
    called_file = ocr_mock.await_args.args[0]
    assert called_file.filename == "sheet-preprocessed.png"
    assert "42" in aggregate.text
    assert results[0].fileName == "sheet-preprocessed.png"


def test_ocr_files_default_skips_prepare():
    upload = UploadFileMeta(
        filename="sheet.png",
        content_type="image/png",
        data=_png_bytes(np.full((100, 80, 3), 255, dtype=np.uint8)),
    )
    fake_ocr = OcrFileResult(text="raw", latex="", confidence=None)

    with (
        patch(
            "app.answer_sheet_preprocess.prepare_answer_sheet_files_for_ocr",
            new_callable=AsyncMock,
        ) as prepare_mock,
        patch(
            "app.ocr.ocr_single_file",
            new_callable=AsyncMock,
            return_value=fake_ocr,
        ),
    ):
        asyncio.run(ocr_files([upload], document_type="default"))

    prepare_mock.assert_not_called()


def test_ocr_files_mathpix_skips_prepare(monkeypatch):
    """Mathpix path must use original uploads — no OpenCV preprocess."""
    monkeypatch.setenv("OCR_PROVIDER", "mathpix")
    # Reload settings-backed helper after env change.
    from app import llm as llm_mod

    monkeypatch.setattr(llm_mod.settings, "ocr_provider", "mathpix")

    upload = UploadFileMeta(
        filename="sheet.png",
        content_type="image/png",
        data=_png_bytes(np.full((100, 80, 3), 255, dtype=np.uint8)),
    )
    fake_ocr = OcrFileResult(text="mathpix raw", latex="", confidence=0.95)

    with (
        patch(
            "app.answer_sheet_preprocess.prepare_answer_sheet_files_for_ocr",
            new_callable=AsyncMock,
        ) as prepare_mock,
        patch(
            "app.ocr.ocr_single_file",
            new_callable=AsyncMock,
            return_value=fake_ocr,
        ) as ocr_mock,
    ):
        results, aggregate = asyncio.run(
            ocr_files([upload], document_type="answer_sheet")
        )

    prepare_mock.assert_not_called()
    ocr_mock.assert_awaited_once()
    called_file = ocr_mock.await_args.args[0]
    assert called_file.filename == "sheet.png"
    assert results[0].source == "mathpix"
    assert results[0].fileName == "sheet.png"
    assert "mathpix raw" in aggregate.text


def test_preprocess_survives_optional_step_failure(monkeypatch):
    """Optional OpenCV step exceptions must not abort the preprocess."""

    def boom(*_args, **_kwargs):
        raise RuntimeError("synthetic step failure")

    monkeypatch.setattr("app.image_preprocess._scanner_whiten", boom)

    page = np.full((500, 400, 3), 240, dtype=np.uint8)
    cv2.rectangle(page, (50, 60), (350, 80), (20, 20, 20), -1)
    result = preprocess_student_image(_png_bytes(page), max_long_edge=800)
    assert result.png_bytes.startswith(b"\x89PNG")
    assert "scanner_whiten_skipped" in result.meta["steps"]


def test_pdf_render_scale_caps_huge_page():
    scale = pdf_render_scale(20000, 20000, dpi=150)
    assert scale <= 2048 / 20000
    assert scale < 150 / 72


def test_render_huge_point_page_stays_under_cap():
    writer = PdfWriter()
    writer.add_blank_page(width=20000, height=20000)
    buf = io.BytesIO()
    writer.write(buf)
    pages = render_pdf_pages_to_png(buf.getvalue(), filename="huge.pdf")
    assert len(pages) == 1
    image = cv2.imdecode(np.frombuffer(pages[0].data, dtype=np.uint8), cv2.IMREAD_COLOR)
    assert image is not None
    assert max(image.shape[0], image.shape[1]) <= 2048


def test_prepare_opened_empty_does_not_return_original_pdf():
    original = b"%PDF-placeholder-original"
    upload = UploadFileMeta(
        filename="packet.pdf",
        content_type="application/pdf",
        data=original,
    )

    with patch(
        "app.answer_sheet_preprocess.iter_pdf_pages_as_png",
        side_effect=PdfRasterizeEmptyError("opened but empty"),
    ):
        with pytest.raises(ValueError, match="Could not rasterize"):
            asyncio.run(prepare_answer_sheet_files_for_ocr([upload], max_files=40))
