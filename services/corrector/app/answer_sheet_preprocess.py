"""Prepare student answer-sheet uploads for OCR (PDF expand + OpenCV enhance)."""

from __future__ import annotations

import asyncio
import logging
from typing import Sequence

from app.concurrency_limits import clamp_int
from app.image_preprocess import preprocess_student_image
from app.pdf_utils import render_pdf_pages_to_png
from app.schemas import UploadFileMeta

logger = logging.getLogger(__name__)

PREPROCESS_CONCURRENCY = clamp_int("PREPROCESS_CONCURRENCY", default=3, lo=1, hi=8)


def _preprocess_image_bytes(
    data: bytes,
    *,
    filename: str,
) -> UploadFileMeta | None:
    """Return a preprocessed PNG meta, or None on failure."""
    try:
        result = preprocess_student_image(data)
    except Exception as exc:  # noqa: BLE001 — fail-open at prepare layer
        logger.warning(
            "answer-sheet preprocess failed for %s; using original bytes: %s",
            filename,
            exc,
        )
        return None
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
    """Expand/preprocess one upload; never raises — fail-open to original."""
    content_type = (file.content_type or "").lower()

    if content_type == "application/pdf" or file.filename.lower().endswith(".pdf"):
        rendered = render_pdf_pages_to_png(file.data, filename=file.filename)
        if not rendered:
            logger.warning(
                "PDF rasterize produced no pages for %s; OCR will use original PDF",
                file.filename,
            )
            return [file]

        prepared: list[UploadFileMeta] = []
        for page in rendered:
            enhanced = _preprocess_image_bytes(page.data, filename=page.filename)
            prepared.append(enhanced if enhanced is not None else page)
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
    On any per-file/page failure, falls back to original bytes for that item.
    """
    if not files:
        return []

    semaphore = asyncio.Semaphore(PREPROCESS_CONCURRENCY)

    async def _one(file: UploadFileMeta) -> list[UploadFileMeta]:
        async with semaphore:
            return await asyncio.to_thread(_prepare_one_sync, file)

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

    logger.info(
        "answer-sheet preprocess ready inputs=%s outputs=%s concurrency=%s",
        len(files),
        len(prepared),
        PREPROCESS_CONCURRENCY,
    )
    return prepared
