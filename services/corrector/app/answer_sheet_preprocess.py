"""Prepare student answer-sheet uploads for OCR (PDF expand + OpenCV enhance)."""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Sequence

from app.concurrency_limits import clamp_int
from app.pdf_utils import PdfRasterizeEmptyError, iter_pdf_pages_as_png
from app.schemas import UploadFileMeta

logger = logging.getLogger(__name__)

PREPROCESS_CONCURRENCY = clamp_int("PREPROCESS_CONCURRENCY", default=3, lo=1, hi=8)

# Cache so a missing cv2 is logged once, not once per page.
_student_preprocess_fn = None
_student_preprocess_loaded = False


def _student_image_preprocessor():
    """Load OpenCV preprocess. A missing cv2 is a deploy bug, not a skip-PDF path."""
    global _student_preprocess_fn, _student_preprocess_loaded
    if _student_preprocess_loaded:
        return _student_preprocess_fn
    _student_preprocess_loaded = True
    try:
        from app.image_preprocess import preprocess_student_image

        _student_preprocess_fn = preprocess_student_image
    except Exception as exc:  # noqa: BLE001 — ImportError/OSError from missing OpenCV libs
        logger.error(
            "OpenCV preprocess unavailable (%s); rasterized pages will be sent without enhance",
            exc,
        )
        _student_preprocess_fn = None
    return _student_preprocess_fn


def _preprocess_image_bytes(
    data: bytes,
    *,
    filename: str,
) -> UploadFileMeta | None:
    """Return a preprocessed PNG meta, or None on failure."""
    preprocess_student_image = _student_image_preprocessor()
    if preprocess_student_image is None:
        return None
    try:
        result = preprocess_student_image(data)
    except Exception as exc:  # noqa: BLE001 — fail-open at prepare layer
        logger.warning(
            "answer-sheet preprocess failed for %s; using rasterized page: %s",
            filename,
            exc,
        )
        return None
    logger.info("preprocess ok file=%s bytes=%s", filename, len(result.png_bytes))
    return UploadFileMeta(
        filename=_png_filename(filename),
        content_type="image/png",
        data=result.png_bytes,
    )


def _png_filename(filename: str) -> str:
    stem = filename.rsplit(".", 1)[0] if filename else "answer"
    if stem.lower().endswith("-preprocessed"):
        return f"{stem}.png"
    return f"{stem}-preprocessed.png"


def _prepare_one_sync(file: UploadFileMeta) -> list[UploadFileMeta]:
    """Expand/preprocess one upload.

    Healthy PDFs are rasterized page-by-page and enhanced immediately so the
    raw 150 DPI bitmap is not kept for every page at once. A PDF that cannot
    be opened falls back to the original bytes. A PDF that opens but yields
    no pages raises ValueError so the original (possibly huge) file is not
    sent to OCR.
    """
    content_type = (file.content_type or "").lower()

    if content_type == "application/pdf" or file.filename.lower().endswith(".pdf"):
        prepared: list[UploadFileMeta] = []
        try:
            for page in iter_pdf_pages_as_png(file.data, filename=file.filename):
                enhanced = _preprocess_image_bytes(page.data, filename=page.filename)
                prepared.append(enhanced if enhanced is not None else page)
        except PdfRasterizeEmptyError as exc:
            logger.error(
                "PDF %s opened but produced no rasterized pages; refusing original bytes",
                file.filename,
            )
            raise ValueError("Could not rasterize answer sheet PDF") from exc
        if not prepared:
            logger.warning(
                "PDF rasterize could not open %s; OCR will use original PDF",
                file.filename,
            )
            return [file]
        logger.info(
            "answer-sheet PDF %s expanded to %s preprocessed page(s)",
            file.filename,
            len(prepared),
        )
        return prepared

    if content_type.startswith("image/") or not content_type:
        enhanced = _preprocess_image_bytes(file.data, filename=file.filename)
        if enhanced is not None:
            return [enhanced]
        return [file]

    # Unexpected type — pass through; validate_files should have caught this.
    return [file]


async def prepare_answer_sheet_files_for_ocr(
    files: Sequence[UploadFileMeta],
    *,
    max_files: int,
) -> list[UploadFileMeta]:
    """Rasterize PDFs, document-enhance images, return OCR-ready metas.

    Runs OpenCV work in a thread pool with ``PREPROCESS_CONCURRENCY``.
    Corrupt files fall back to original bytes; valid PDFs are expanded to PNGs.
    """
    if not files:
        return []

    semaphore = asyncio.Semaphore(PREPROCESS_CONCURRENCY)

    async def _one(file: UploadFileMeta) -> list[UploadFileMeta]:
        async with semaphore:
            return await asyncio.to_thread(_prepare_one_sync, file)

    started = time.perf_counter()
    batches = await asyncio.gather(*(_one(f) for f in files))
    prepared: list[UploadFileMeta] = []
    for batch in batches:
        prepared.extend(batch)

    if len(prepared) > max_files:
        raise ValueError(
            f"Answer sheet expands to {len(prepared)} page(s)/image(s); "
            f"maximum {max_files} allowed per upload. "
            "Split the PDF or upload fewer pages."
        )

    elapsed_ms = int((time.perf_counter() - started) * 1000)
    logger.info(
        "answer-sheet preprocess ready inputs=%s outputs=%s concurrency=%s elapsed_ms=%s",
        len(files),
        len(prepared),
        PREPROCESS_CONCURRENCY,
        elapsed_ms,
    )
    return prepared
