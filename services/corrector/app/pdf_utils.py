from __future__ import annotations

import io
import logging

from pypdf import PdfReader, PdfWriter

from app.schemas import UploadFileMeta

logger = logging.getLogger(__name__)


def pdf_page_count(data: bytes) -> int:
    try:
        reader = PdfReader(io.BytesIO(data))
        return len(reader.pages)
    except Exception:
        return 1


def split_pdf_into_pages(file: UploadFileMeta) -> list[UploadFileMeta]:
    """Split a multi-page PDF into one UploadFileMeta per page for OCR."""
    if file.content_type != "application/pdf":
        return [file]

    try:
        reader = PdfReader(io.BytesIO(file.data))
    except Exception as exc:
        logger.warning("Could not read PDF %s for page split: %s", file.filename, exc)
        return [file]

    if len(reader.pages) <= 1:
        return [file]

    stem = file.filename.rsplit(".", 1)[0]
    pages: list[UploadFileMeta] = []
    for index, page in enumerate(reader.pages, start=1):
        writer = PdfWriter()
        writer.add_page(page)
        buffer = io.BytesIO()
        writer.write(buffer)
        pages.append(
            UploadFileMeta(
                filename=f"{stem}-page-{index}.pdf",
                content_type="application/pdf",
                data=buffer.getvalue(),
            )
        )

    logger.info("Split %s into %s page(s) for OCR", file.filename, len(pages))
    return pages
