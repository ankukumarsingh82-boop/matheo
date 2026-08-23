from __future__ import annotations

import io
import logging
import os

from typing import Iterator

from pypdf import PdfReader, PdfWriter

from app.schemas import UploadFileMeta

logger = logging.getLogger(__name__)

# Match figure_recovery rasterization so OCR / crops share similar fidelity.
PDF_RENDER_DPI = max(72, int(os.getenv("ANSWER_SHEET_PDF_DPI", "150")))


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


def iter_pdf_pages_as_png(
    data: bytes,
    *,
    filename: str = "document.pdf",
    dpi: int = PDF_RENDER_DPI,
) -> Iterator[UploadFileMeta]:
    """Yield one rasterized PNG page at a time so callers can enhance and drop it.

    Yields nothing if the document cannot be opened. Per-page render failures
    are logged and skipped.
    """
    if not data:
        return

    try:
        import pypdfium2 as pdfium
    except ImportError as exc:
        logger.warning("pypdfium2 unavailable; cannot rasterize %s: %s", filename, exc)
        return

    stem = filename.rsplit(".", 1)[0] if filename else "document"
    scale = dpi / 72.0

    try:
        doc = pdfium.PdfDocument(data)
    except Exception as exc:
        logger.warning("Could not open PDF %s for rasterize: %s", filename, exc)
        return

    rendered = 0
    try:
        page_count = len(doc)
        for index in range(page_count):
            page = None
            try:
                page = doc[index]
                bitmap = page.render(scale=scale)
                pil = bitmap.to_pil()
                buf = io.BytesIO()
                pil.save(buf, format="PNG")
                png_bytes = buf.getvalue()
                del bitmap, pil, buf
                rendered += 1
                yield UploadFileMeta(
                    filename=f"{stem}-page-{index + 1}.png",
                    content_type="image/png",
                    data=png_bytes,
                )
            except Exception as exc:
                logger.warning(
                    "Failed to rasterize %s page %s: %s",
                    filename,
                    index + 1,
                    exc,
                )
            finally:
                close = getattr(page, "close", None)
                if callable(close):
                    close()
    finally:
        doc.close()

    if rendered:
        logger.info(
            "Rasterized %s into %s PNG page(s) at %s DPI",
            filename,
            rendered,
            dpi,
        )


def render_pdf_pages_to_png(
    data: bytes,
    *,
    filename: str = "document.pdf",
    dpi: int = PDF_RENDER_DPI,
) -> list[UploadFileMeta]:
    """Rasterize every PDF page to PNG UploadFileMeta entries.

    Returns an empty list if the document cannot be opened or yields no pages.
    """
    return list(iter_pdf_pages_as_png(data, filename=filename, dpi=dpi))
