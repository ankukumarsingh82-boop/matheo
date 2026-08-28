"""Azure Document Intelligence prebuilt-layout client (figures + tables + text)."""

from __future__ import annotations

import asyncio
import logging
import os
import time
from dataclasses import dataclass, field
from typing import Any, Optional

import httpx

from app.ocr import _parse_timeout_schedule

logger = logging.getLogger(__name__)

DEFAULT_API_VERSION = "2024-11-30"
FIGURE_CONFIDENCE_DEFAULT = 0.85
# Below this, teacher review is suggested (still auto-attached).
LOW_CONFIDENCE_THRESHOLD = float(os.getenv("LAYOUT_FIGURE_CONFIDENCE_THRESHOLD", "0.55"))
LAYOUT_MAX_ATTEMPTS = max(1, int(os.getenv("LAYOUT_ANALYZE_MAX_ATTEMPTS", "3")))
LAYOUT_RETRY_BASE_DELAY_S = float(os.getenv("LAYOUT_ANALYZE_RETRY_BASE_DELAY_S", "2"))
LAYOUT_CONNECT_TIMEOUT_SCHEDULE_S = _parse_timeout_schedule(
    os.getenv("LAYOUT_CONNECT_TIMEOUT_SCHEDULE_S", ""), [8.0, 14.0, 25.0]
)
LAYOUT_REQUEST_TIMEOUT_S = float(os.getenv("LAYOUT_REQUEST_TIMEOUT_S", "120"))
LAYOUT_RETRYABLE_STATUS = {429, 500, 502, 503, 504}


def layout_connect_timeout_for_attempt(attempt: int) -> float:
    index = min(max(attempt, 1), len(LAYOUT_CONNECT_TIMEOUT_SCHEDULE_S)) - 1
    return LAYOUT_CONNECT_TIMEOUT_SCHEDULE_S[index]


@dataclass
class LayoutFigure:
    id: str
    page: int
    polygon: list[float] = field(default_factory=list)
    caption: Optional[str] = None
    confidence: float = FIGURE_CONFIDENCE_DEFAULT
    image_bytes: bytes = b""
    mime_type: str = "image/png"
    fig_label: Optional[str] = None  # e.g. Fig. 6.3 from caption/nearby text


@dataclass
class LayoutTable:
    page: int
    row_count: int
    column_count: int
    markdown: str
    polygon: list[float] = field(default_factory=list)
    span_offset: int | None = None


@dataclass
class LayoutPageResult:
    page: int
    width: float
    height: float
    text: str
    unit: str = "inch"
    lines: list[dict[str, Any]] = field(default_factory=list)
    words: list[dict[str, Any]] = field(default_factory=list)
    figures: list[LayoutFigure] = field(default_factory=list)
    tables: list[LayoutTable] = field(default_factory=list)


@dataclass
class LayoutDocumentResult:
    pages: list[LayoutPageResult]
    content: str
    figures: list[LayoutFigure]
    tables: list[LayoutTable]


# Heuristic constants downstream (segmenter, marks_column, figure_recovery)
# are calibrated in inches for letter-width pages. DI reports pixel units for
# image uploads; rescale those pages so width == 8.5 "pseudo-inches".
NORMALIZED_PAGE_WIDTH_IN = 8.5


def _scale_polygon(polygon: list[float], scale: float) -> list[float]:
    return [value * scale for value in polygon]


def normalize_pixel_pages(
    pages: list[LayoutPageResult],
    figures: list[LayoutFigure],
    tables: list[LayoutTable],
) -> None:
    """Convert pixel-unit pages (image uploads) to pseudo-inch coordinates in place."""
    scales: dict[int, float] = {}
    for page in pages:
        if page.unit != "pixel" or page.width <= 0:
            continue
        scale = NORMALIZED_PAGE_WIDTH_IN / page.width
        scales[page.page] = scale
        page.width = page.width * scale
        page.height = page.height * scale
        page.unit = "inch"
        for line in page.lines:
            polygon = line.get("polygon")
            if polygon:
                line["polygon"] = _scale_polygon(list(polygon), scale)
        for word in page.words:
            polygon = word.get("polygon")
            if polygon:
                word["polygon"] = _scale_polygon(list(polygon), scale)
    if not scales:
        return
    for figure in figures:
        scale = scales.get(figure.page)
        if scale and figure.polygon:
            figure.polygon = _scale_polygon(figure.polygon, scale)
    for table in tables:
        scale = scales.get(table.page)
        if scale and table.polygon:
            table.polygon = _scale_polygon(table.polygon, scale)


def layout_configured() -> bool:
    endpoint = (os.getenv("AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT") or "").strip()
    key = (os.getenv("AZURE_DOCUMENT_INTELLIGENCE_KEY") or "").strip()
    return bool(endpoint and key)


def _endpoint() -> str:
    raw = (os.getenv("AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT") or "").strip().rstrip("/")
    if not raw:
        raise RuntimeError(
            "AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT is not set. "
            "Provision an Azure Document Intelligence resource and wire the endpoint."
        )
    return raw


def _key() -> str:
    key = (os.getenv("AZURE_DOCUMENT_INTELLIGENCE_KEY") or "").strip()
    if not key:
        raise RuntimeError(
            "AZURE_DOCUMENT_INTELLIGENCE_KEY is not set. "
            "Provision an Azure Document Intelligence resource and wire the key."
        )
    return key


def _api_version() -> str:
    return (os.getenv("AZURE_DOCUMENT_INTELLIGENCE_API_VERSION") or DEFAULT_API_VERSION).strip()


def _escape_md_cell(text: str) -> str:
    return text.replace("|", r"\|")


def _table_to_markdown(table: dict[str, Any]) -> str:
    row_count = int(table.get("rowCount") or 0)
    col_count = int(table.get("columnCount") or 0)
    cells = table.get("cells") or []
    grid: list[list[str]] = [["" for _ in range(col_count)] for _ in range(row_count)]
    for cell in cells:
        r = int(cell.get("rowIndex") or 0)
        c = int(cell.get("columnIndex") or 0)
        if 0 <= r < row_count and 0 <= c < col_count:
            grid[r][c] = _escape_md_cell(str(cell.get("content") or "").replace("\n", " ").strip())
    if not grid:
        return ""
    lines = ["| " + " | ".join(grid[0]) + " |"]
    lines.append("| " + " | ".join(["---"] * col_count) + " |")
    for row in grid[1:]:
        lines.append("| " + " | ".join(row) + " |")
    return "\n".join(lines)


def _guess_fig_label(caption: Optional[str], content: str, span_offset: int | None) -> Optional[str]:
    import re

    candidates: list[str] = []
    if caption:
        candidates.append(caption)
    if span_offset is not None and content:
        start = max(0, span_offset - 80)
        end = min(len(content), span_offset + 120)
        candidates.append(content[start:end])
    pattern = re.compile(r"Fig(?:ure)?\.?\s*(\d+(?:\.\d+)*)", re.IGNORECASE)
    for text in candidates:
        match = pattern.search(text or "")
        if match:
            return f"Fig. {match.group(1)}"
    return None


def _is_retryable_layout_error(exc: BaseException) -> bool:
    if isinstance(exc, httpx.TransportError):
        return True
    if isinstance(exc, httpx.HTTPStatusError) and exc.response is not None:
        return exc.response.status_code in LAYOUT_RETRYABLE_STATUS
    return False


async def analyze_layout(
    data: bytes,
    *,
    content_type: str,
    filename: str = "document",
) -> LayoutDocumentResult:
    """Run prebuilt-layout with figure crops, retrying Azure connect drops."""
    last_error: BaseException | None = None
    for attempt in range(1, LAYOUT_MAX_ATTEMPTS + 1):
        try:
            return await _analyze_layout_once(
                data,
                content_type=content_type,
                filename=filename,
                attempt=attempt,
            )
        except Exception as exc:
            last_error = exc
            if not _is_retryable_layout_error(exc) or attempt >= LAYOUT_MAX_ATTEMPTS:
                break
            delay_s = LAYOUT_RETRY_BASE_DELAY_S * (2 ** (attempt - 1))
            logger.warning(
                "Azure layout network error for %s — retry %s/%s in %.1fs: %s",
                filename,
                attempt,
                LAYOUT_MAX_ATTEMPTS,
                delay_s,
                str(exc).strip() or type(exc).__name__,
            )
            await asyncio.sleep(delay_s)

    if last_error and not _is_retryable_layout_error(last_error):
        raise last_error
    detail = str(last_error).strip() or type(last_error).__name__ if last_error else "unknown error"
    raise RuntimeError(
        f"Azure Document Intelligence timed out while reading {filename} ({detail}). "
        "Please retry the upload."
    ) from last_error


async def _analyze_layout_once(
    data: bytes,
    *,
    content_type: str,
    filename: str = "document",
    attempt: int = 1,
) -> LayoutDocumentResult:
    """Run prebuilt-layout with figure crops."""
    endpoint = _endpoint()
    key = _key()
    api_version = _api_version()
    analyze_url = (
        f"{endpoint}/documentintelligence/documentModels/prebuilt-layout:analyze"
        f"?api-version={api_version}&output=figures"
    )

    headers = {
        "Ocp-Apim-Subscription-Key": key,
        "Content-Type": content_type or "application/octet-stream",
    }

    timeout = httpx.Timeout(
        LAYOUT_REQUEST_TIMEOUT_S,
        connect=layout_connect_timeout_for_attempt(attempt),
    )
    # Bind IPv4 so macOS/httpx does not stall on IPv4-mapped IPv6 addresses.
    transport = httpx.AsyncHTTPTransport(local_address="0.0.0.0")
    async with httpx.AsyncClient(timeout=timeout, transport=transport) as client:
        submit = await client.post(analyze_url, headers=headers, content=data)
        if submit.status_code in LAYOUT_RETRYABLE_STATUS:
            raise httpx.HTTPStatusError(
                f"Azure layout analyze failed ({submit.status_code})",
                request=submit.request,
                response=submit,
            )
        if submit.status_code not in (200, 202):
            raise RuntimeError(
                f"Azure layout analyze failed ({submit.status_code}): {submit.text[:500]}"
            )

        operation_url = submit.headers.get("operation-location") or submit.headers.get(
            "Operation-Location"
        )
        if not operation_url:
            raise RuntimeError("Azure layout did not return Operation-Location")

        result_payload: dict[str, Any] = {}
        deadline = time.monotonic() + float(os.getenv("LAYOUT_ANALYZE_TIMEOUT_S", "180"))
        while time.monotonic() < deadline:
            poll = await client.get(
                operation_url,
                headers={"Ocp-Apim-Subscription-Key": key},
            )
            poll.raise_for_status()
            result_payload = poll.json()
            status = str(result_payload.get("status") or "").lower()
            if status == "succeeded":
                break
            if status in ("failed", "canceled"):
                raise RuntimeError(f"Azure layout analyze {status}: {result_payload}")
            await asyncio.sleep(1.0)
        else:
            raise RuntimeError("Azure layout analyze timed out")

        analyze = result_payload.get("analyzeResult") or {}
        content = str(analyze.get("content") or "")
        pages_raw = analyze.get("pages") or []
        figures_raw = analyze.get("figures") or []
        tables_raw = analyze.get("tables") or []

        # resultId is last path segment of operation URL (without query)
        result_id = operation_url.rstrip("/").split("/")[-1].split("?")[0]

        figures: list[LayoutFigure] = []
        for index, fig in enumerate(figures_raw):
            fig_id = str(fig.get("id") or f"{index + 1}")
            regions = fig.get("boundingRegions") or []
            page = int(regions[0].get("pageNumber") or 1) if regions else 1
            polygon = list(regions[0].get("polygon") or []) if regions else []
            caption_obj = fig.get("caption") or {}
            caption = (
                str(caption_obj.get("content") or "").strip()
                if isinstance(caption_obj, dict)
                else None
            )
            spans = fig.get("spans") or []
            span_offset = int(spans[0].get("offset")) if spans else None
            fig_label = _guess_fig_label(caption, content, span_offset)

            image_bytes = b""
            mime_type = "image/png"
            try:
                fig_url = (
                    f"{endpoint}/documentintelligence/documentModels/prebuilt-layout"
                    f"/analyzeResults/{result_id}/figures/{fig_id}"
                    f"?api-version={api_version}"
                )
                img_resp = await client.get(
                    fig_url,
                    headers={"Ocp-Apim-Subscription-Key": key},
                )
                if img_resp.status_code == 200 and img_resp.content:
                    image_bytes = img_resp.content
                    mime_type = img_resp.headers.get("content-type") or "image/png"
            except Exception as exc:  # noqa: BLE001
                logger.warning("Failed to download layout figure %s: %s", fig_id, exc)

            # Heuristic confidence: caption/label present → higher
            confidence = 0.9 if fig_label or caption else 0.65
            if not image_bytes:
                confidence = min(confidence, 0.4)

            figures.append(
                LayoutFigure(
                    id=fig_id,
                    page=page,
                    polygon=polygon,
                    caption=caption or None,
                    confidence=confidence,
                    image_bytes=image_bytes,
                    mime_type=mime_type.split(";")[0].strip(),
                    fig_label=fig_label,
                )
            )

        tables: list[LayoutTable] = []
        for table in tables_raw:
            regions = table.get("boundingRegions") or []
            page = int(regions[0].get("pageNumber") or 1) if regions else 1
            polygon = list(regions[0].get("polygon") or []) if regions else []
            spans = table.get("spans") or []
            span_offset = int(spans[0].get("offset")) if spans else None
            tables.append(
                LayoutTable(
                    page=page,
                    row_count=int(table.get("rowCount") or 0),
                    column_count=int(table.get("columnCount") or 0),
                    markdown=_table_to_markdown(table),
                    polygon=polygon,
                    span_offset=span_offset,
                )
            )

        page_results: list[LayoutPageResult] = []
        for page in pages_raw:
            page_num = int(page.get("pageNumber") or 1)
            page_width = float(page.get("width") or 0)
            page_height = float(page.get("height") or 0)
            page_unit = str(page.get("unit") or "inch")
            page_lines = list(page.get("lines") or [])
            page_words = list(page.get("words") or [])
            page_results.append(
                LayoutPageResult(
                    page=page_num,
                    width=page_width,
                    height=page_height,
                    text="",
                    unit=page_unit,
                    lines=page_lines,
                    words=page_words,
                    figures=[f for f in figures if f.page == page_num],
                    tables=[t for t in tables if t.page == page_num],
                )
            )

        if not page_results:
            page_results.append(
                LayoutPageResult(
                    page=1,
                    width=0,
                    height=0,
                    text=content,
                    figures=figures,
                    tables=tables,
                )
            )

        normalize_pixel_pages(page_results, figures, tables)

        # Drop letterhead/logo "figures", then recover maths crops from Fig. labels.
        from app.figure_recovery import (
            filter_question_figures,
            normalize_fig_label,
            recover_figures_from_fig_labels,
        )

        refined_figures: list[LayoutFigure] = []
        for page_result in page_results:
            kept = filter_question_figures(
                page_result.figures,
                page_width=page_result.width,
                page_height=page_result.height,
            )
            existing_labels = {
                normalize_fig_label(f.fig_label) or ""
                for f in kept
                if normalize_fig_label(f.fig_label)
            }
            recovered = recover_figures_from_fig_labels(
                page_number=page_result.page,
                page_width=page_result.width,
                page_height=page_result.height,
                lines=page_result.lines,
                pdf_page_bytes=data,
                existing_labels={label for label in existing_labels if label},
            )
            page_figures = kept + recovered
            page_result.figures = page_figures
            refined_figures.extend(page_figures)

        figures = refined_figures

        logger.info(
            "Azure layout OK file=%s figures=%s tables=%s content_len=%s",
            filename,
            len(figures),
            len(tables),
            len(content),
        )
        return LayoutDocumentResult(
            pages=page_results,
            content=content,
            figures=figures,
            tables=tables,
        )


def layout_from_analyze_result(analyze: dict[str, Any]) -> LayoutDocumentResult:
    """Parse a cached Document Intelligence analyzeResult (polygons/lines only)."""
    content = str(analyze.get("content") or "")
    pages_raw = analyze.get("pages") or []
    figures_raw = analyze.get("figures") or []
    tables_raw = analyze.get("tables") or []

    figures: list[LayoutFigure] = []
    for index, fig in enumerate(figures_raw):
        fig_id = str(fig.get("id") or f"{index + 1}")
        regions = fig.get("boundingRegions") or []
        page = int(regions[0].get("pageNumber") or 1) if regions else 1
        polygon = list(regions[0].get("polygon") or []) if regions else []
        caption_obj = fig.get("caption") or {}
        caption = (
            str(caption_obj.get("content") or "").strip()
            if isinstance(caption_obj, dict)
            else None
        )
        figures.append(
            LayoutFigure(
                id=fig_id,
                page=page,
                polygon=polygon,
                caption=caption or None,
            )
        )

    tables: list[LayoutTable] = []
    for table in tables_raw:
        regions = table.get("boundingRegions") or []
        page = int(regions[0].get("pageNumber") or 1) if regions else 1
        polygon = list(regions[0].get("polygon") or []) if regions else []
        spans = table.get("spans") or []
        span_offset = int(spans[0].get("offset")) if spans else None
        tables.append(
            LayoutTable(
                page=page,
                row_count=int(table.get("rowCount") or 0),
                column_count=int(table.get("columnCount") or 0),
                markdown=_table_to_markdown(table),
                polygon=polygon,
                span_offset=span_offset,
            )
        )

    page_results: list[LayoutPageResult] = []
    for page in pages_raw:
        page_num = int(page.get("pageNumber") or 1)
        page_results.append(
            LayoutPageResult(
                page=page_num,
                width=float(page.get("width") or 0),
                height=float(page.get("height") or 0),
                text="",
                unit=str(page.get("unit") or "inch"),
                lines=list(page.get("lines") or []),
                words=list(page.get("words") or []),
                figures=[item for item in figures if item.page == page_num],
                tables=[item for item in tables if item.page == page_num],
            )
        )
    if not page_results:
        page_results.append(
            LayoutPageResult(
                page=1,
                width=0,
                height=0,
                text=content,
                figures=figures,
                tables=tables,
            )
        )
    normalize_pixel_pages(page_results, figures, tables)
    return LayoutDocumentResult(
        pages=page_results,
        content=content,
        figures=figures,
        tables=tables,
    )


def is_low_confidence(figure: LayoutFigure) -> bool:
    return figure.confidence < LOW_CONFIDENCE_THRESHOLD
