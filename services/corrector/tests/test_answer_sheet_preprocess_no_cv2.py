"""Preprocess prepare-step tests that must run even when OpenCV is not installed."""

from __future__ import annotations

import asyncio
from unittest.mock import patch

from app.answer_sheet_preprocess import prepare_answer_sheet_files_for_ocr
from app.schemas import UploadFileMeta


def test_prepare_without_opencv_keeps_original_bytes():
    upload = UploadFileMeta(
        filename="sheet.jpg",
        content_type="image/jpeg",
        data=b"\xff\xd8original-jpeg-bytes",
    )
    with patch(
        "app.answer_sheet_preprocess._student_image_preprocessor",
        return_value=None,
    ):
        prepared = asyncio.run(prepare_answer_sheet_files_for_ocr([upload], max_files=40))
    assert len(prepared) == 1
    assert prepared[0].data == upload.data
    assert prepared[0].filename == upload.filename
