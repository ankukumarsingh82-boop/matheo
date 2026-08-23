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
MAX_RENDER_LONG_EDGE = 2048


class PdfCannotOpenError(Exception):
    """PDF bytes could not be opened for rasterize."""


class PdfRasterizeEmptyError(Exception):
    """PDF opened but no page could be rendered."""


def pdf_render_scale(
    width_pt: float,
    height_pt: float,
    *,
    dpi: int,
    max_long_edge: int = MAX_RENDER_LONG_EDGE,
) -> float:
    """Return a pypdfium2 render scale that never exceeds ``max_long_edge`` pixels."""
    if width_pt <= 0 or height_pt <= 0:
        return 1.0
    return min(dpi / 72.0, max_long_edge / max(width_pt, height_pt))


def _page_size_pt(page: object) -> tuple[float, float]:
    get_size = getattr(page, "get_size", None)
    if callable(get_size):
        size = get_size()
        return float(size[0]), float(size[1])
    return float(page.get_width()), float(page.get_height())  # type: ignore[attr-defined]


def _retry_scale(scale: float, width_pt: float, height_pt: float) -> float:
    long_pt = max(width_pt, height_pt)
    floor = (1024.0 / long_pt) if long_pt > 0 else scale / 2.0
    return max(scale / 2.0, floor)


def _render_page_png(page: object, *, scale: float) -> tuple[bytes, int, int]:
    bitmap = page.render(scale=scale)  # type: ignore[attr-defined]
    pil = bitmap.to_pil()
    width, height = pil.size
    buf = io.BytesIO()
    pil.save(buf, format="PNG")
    png_bytes = buf.getvalue()
    del bitmap, pil, buf
    return png_bytes, width, height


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

    Yields nothing if the document cannot be opened. If the document opens but
    every page fails, raises ``PdfRasterizeEmptyError`` so callers do not
    fail-open to the original (possibly huge) PDF.
    """
    if not data:
        return

    try:
        import pypdfium2 as pdfium
    except ImportError as exc:
        logger.warning("pypdfium2 unavailable; cannot rasterize %s: %s", filename, exc)
        return

    stem = filename.rsplit(".", 1)[0] if filename else "document"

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
                width_pt, height_pt = _page_size_pt(page)
                scale = pdf_render_scale(width_pt, height_pt, dpi=dpi)
                try:
                    png_bytes, pixel_w, pixel_h = _render_page_png(page, scale=scale)
                except Exception as first_exc:
                    retry_scale = _retry_scale(scale, width_pt, height_pt)
                    if retry_scale >= scale:
                        raise
                    logger.warning(
                        "Rasterize %s page %s at scale=%.4f failed (%s); retrying at scale=%.4f",
                        filename,
                        index + 1,
                        scale,
                        first_exc,
                        retry_scale,
                    )
                    png_bytes, pixel_w, pixel_h = _render_page_png(page, scale=retry_scale)
                    scale = retry_scale
                rendered += 1
                logger.info(
                    "Rasterized %s page %s at scale=%.4f size=%sx%s (page pt=%.1fx%.1f)",
                    filename,
                    index + 1,
                    scale,
                    pixel_w,
                    pixel_h,
                    width_pt,
                    height_pt,
                )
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

    if rendered == 0:
        raise PdfRasterizeEmptyError(
            f"Could not rasterize answer sheet PDF ({filename})"
        )

    logger.info(
        "Rasterized %s into %s PNG page(s) at cap %spx",
        filename,
        rendered,
        MAX_RENDER_LONG_EDGE,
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
    try:
        return list(iter_pdf_pages_as_png(data, filename=filename, dpi=dpi))
    except PdfRasterizeEmptyError:
        return []
