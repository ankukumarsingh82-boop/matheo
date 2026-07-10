"""Tests for PDF page splitting in question setup pipeline."""

import pytest

pypdf = pytest.importorskip("pypdf")

from app.pdf_utils import split_pdf_into_pages  # noqa: E402
from app.schemas import UploadFileMeta  # noqa: E402


def test_split_non_pdf_unchanged():
    meta = UploadFileMeta(filename="photo.png", content_type="image/png", data=b"png")
    pages = split_pdf_into_pages(meta)
    assert pages == [meta]


def test_split_invalid_pdf_returns_original():
    meta = UploadFileMeta(filename="bad.pdf", content_type="application/pdf", data=b"not-a-pdf")
    pages = split_pdf_into_pages(meta)
    assert pages == [meta]
