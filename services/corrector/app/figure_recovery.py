"""Recover maths figures Azure DI misses (e.g. number-line graphs) and drop logos."""

from __future__ import annotations

import io
import logging
import re
from typing import Any, Optional

from app.azure_layout import LayoutFigure

logger = logging.getLogger(__name__)

FIG_LABEL_LINE_RE = re.compile(r"Fig(?:ure)?\.?\s*(\d+(?:\.\d+)*)", re.IGNORECASE)
LOGO_TEXT_RE = re.compile(
    r"\b(institute|academy|school|college|your success|logo)\b",
    re.IGNORECASE,
)
PHYSICS_FIGURE_HINT_RE = re.compile(
    r"\b(circuit|ray diagram|free[- ]body|fbd|lens|mirror|prism|solenoid|"
    r"field lines?|force arrow|v[–-]t|s[–-]t graph)\b",
    re.IGNORECASE,
)

# Header band: DI often tags letterheads/logos here, not question diagrams.
HEADER_BAND_RATIO = 0.12
# Number-line / graph crops above a "Fig. x.y" caption.
DEFAULT_CROP_HEIGHT_IN = 0.95
MIN_CROP_HEIGHT_IN = 0.35
RENDER_DPI = 150
# Keep recovered crops clear of letterhead even when captions sit high on the page.
HEADER_FLOOR_IN = 0.55


def polygon_bbox(polygon: list[float]) -> tuple[float, float, float, float] | None:
    if not polygon or len(polygon) < 4:
        return None
    xs = polygon[0::2]
    ys = polygon[1::2]
    if not xs or not ys:
        return None
    return min(xs), min(ys), max(xs), max(ys)


def normalize_fig_label(label: str | None) -> str | None:
    if not label:
        return None
    match = FIG_LABEL_LINE_RE.search(label)
    if not match:
        return None
    return f"Fig. {match.group(1)}"


def is_header_logo_figure(
    figure: LayoutFigure,
    *,
    page_width: float,
    page_height: float,
) -> bool:
    """True for page letterheads / corner logos that should not bind to questions."""
    if page_height <= 0:
        return False
    blob = f"{figure.caption or ''} {figure.fig_label or ''}"
    if PHYSICS_FIGURE_HINT_RE.search(blob):
        return False
    bbox = polygon_bbox(figure.polygon)
    if not bbox:
        # No geometry — keep unless caption looks like branding.
        return bool(LOGO_TEXT_RE.search(blob))

    _x0, y0, _x1, y1 = bbox
    height = max(0.0, y1 - y0)
    width = max(0.0, _x1 - _x0)
    # Wide diagrams sitting below the letterhead (circuits, graphs) are not logos.
    if width >= page_width * 0.35 and y0 > page_height * 0.08:
        return bool(LOGO_TEXT_RE.search(blob))
    # Entirely (or mostly) inside the top header band.
    if y1 <= page_height * HEADER_BAND_RATIO:
        return True
    if y0 <= page_height * 0.08 and height <= max(1.3, page_height * 0.1):
        return True
    # Small square-ish mark in the top-left corner (common school logos).
    if (
        y0 <= page_height * 0.1
        and _x0 <= page_width * 0.25
        and width <= page_width * 0.25
        and height <= page_height * 0.12
    ):
        return True
    return bool(LOGO_TEXT_RE.search(blob))


def filter_question_figures(
    figures: list[LayoutFigure],
    *,
    page_width: float,
    page_height: float,
) -> list[LayoutFigure]:
    kept: list[LayoutFigure] = []
    for figure in figures:
        if is_header_logo_figure(figure, page_width=page_width, page_height=page_height):
            logger.info(
                "Dropping header/logo figure id=%s page=%s",
                figure.id,
                figure.page,
            )
            continue
        kept.append(figure)
    return kept


def render_pdf_page_png(pdf_bytes: bytes, *, dpi: int = RENDER_DPI) -> tuple[bytes, int, int]:
    """Rasterize the first page of a single-page PDF to PNG bytes."""
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(pdf_bytes)
    try:
        page = doc[0]
        scale = dpi / 72.0
        bitmap = page.render(scale=scale)
        pil = bitmap.to_pil()
        width, height = pil.size
        buf = io.BytesIO()
        pil.save(buf, format="PNG")
        return buf.getvalue(), width, height
    finally:
        doc.close()


def _crop_png(
    png_bytes: bytes,
    *,
    left: float,
    top: float,
    right: float,
    bottom: float,
    page_width_in: float,
    page_height_in: float,
) -> bytes | None:
    from PIL import Image

    if page_width_in <= 0 or page_height_in <= 0:
        return None
    image = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    px_w, px_h = image.size
    x0 = int(max(0, min(px_w - 1, round((left / page_width_in) * px_w))))
    x1 = int(max(x0 + 1, min(px_w, round((right / page_width_in) * px_w))))
    y0 = int(max(0, min(px_h - 1, round((top / page_height_in) * px_h))))
    y1 = int(max(y0 + 1, min(px_h, round((bottom / page_height_in) * px_h))))
    if x1 - x0 < 8 or y1 - y0 < 8:
        return None
    cropped = image.crop((x0, y0, x1, y1))
    # Reject near-blank crops (logo filter / empty gap).
    extrema = cropped.convert("L").getextrema()
    if extrema and extrema[0] >= 245 and extrema[1] >= 245:
        return None
    # Keep crops compact for extract payloads.
    max_w = 900
    if cropped.width > max_w:
        ratio = max_w / float(cropped.width)
        cropped = cropped.resize(
            (max_w, max(1, int(cropped.height * ratio))),
            Image.Resampling.LANCZOS,
        )
    out = io.BytesIO()
    cropped.save(out, format="PNG", optimize=True)
    return out.getvalue()


def recover_figures_from_fig_labels(
    *,
    page_number: int,
    page_width: float,
    page_height: float,
    lines: list[dict[str, Any]],
    pdf_page_bytes: bytes,
    existing_labels: set[str],
) -> list[LayoutFigure]:
    """
    For each printed "Fig. x.y" caption line, crop the band above it.
    School papers usually place the diagram directly above the Fig. label.
    """
    if page_width <= 0 or page_height <= 0 or not lines:
        return []

    try:
        png_bytes, _px_w, _px_h = render_pdf_page_png(pdf_page_bytes)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Could not rasterize page %s for figure recovery: %s", page_number, exc)
        return []

    recovered: list[LayoutFigure] = []
    seen_labels: set[str] = set(existing_labels)

    # Only short "Fig. x.y" caption lines — not prose that merely mentions a figure.
    caption_rows: list[tuple[str, float, float, float, float]] = []
    for line in lines:
        text = str(line.get("content") or "").strip()
        loose = re.fullmatch(
            r"Fig(?:ure)?\.?\s*(\d+(?:\.\d+)*)\s*[.:]?\s*",
            text,
            re.IGNORECASE,
        )
        if not loose:
            continue
        label = f"Fig. {loose.group(1)}"
        bbox = polygon_bbox(list(line.get("polygon") or []))
        if not bbox:
            continue
        caption_rows.append((label, *bbox))

    caption_rows.sort(key=lambda row: row[2])  # by y0

    for index, (label, x0, y0, x1, y1) in enumerate(caption_rows):
        if label.lower() in {s.lower() for s in seen_labels}:
            continue

        prev_bottom = HEADER_FLOOR_IN
        if index > 0:
            prev_bottom = max(prev_bottom, caption_rows[index - 1][4])

        crop_bottom = max(0.0, y0 - 0.03)
        crop_top = max(prev_bottom + 0.04, crop_bottom - DEFAULT_CROP_HEIGHT_IN)
        crop_below = False

        # Captions just under the header often have the diagram BELOW the label
        # (page-2 continuation figures). Fall back to a below-caption band.
        if crop_bottom - crop_top < MIN_CROP_HEIGHT_IN:
            next_top = page_height - 0.4
            if index + 1 < len(caption_rows):
                next_top = caption_rows[index + 1][2]
            # Also stop before dense question text ~0.9" below when possible.
            crop_top = y1 + 0.04
            crop_bottom = min(next_top - 0.05, crop_top + DEFAULT_CROP_HEIGHT_IN)
            crop_below = True
            if crop_bottom - crop_top < MIN_CROP_HEIGHT_IN:
                logger.info(
                    "No usable band for %s on page %s (above or below)",
                    label,
                    page_number,
                )
                continue

        # Number lines are usually wide; keep a generous horizontal window.
        x_center = (x0 + x1) / 2.0
        crop_left = max(0.35, min(x0 - 0.4, x_center - 3.2))
        crop_right = min(page_width - 0.35, max(x1 + 0.4, x_center + 3.2))
        if 0.25 * page_width <= x_center <= 0.75 * page_width:
            crop_left = max(0.4, min(crop_left, 0.6))
            crop_right = min(page_width - 0.4, max(crop_right, page_width - 0.6))

        image_bytes = _crop_png(
            png_bytes,
            left=crop_left,
            top=crop_top,
            right=crop_right,
            bottom=crop_bottom,
            page_width_in=page_width,
            page_height_in=page_height,
        )
        # Above-caption band that sits in the letterhead is almost always a logo.
        header_end = max(HEADER_FLOOR_IN, page_height * HEADER_BAND_RATIO)
        overlap = max(0.0, min(crop_bottom, header_end) - crop_top)
        headerish = (crop_bottom - crop_top) > 0 and overlap >= 0.55 * (crop_bottom - crop_top)
        if (not image_bytes or headerish) and not crop_below:
            next_top = page_height - 0.4
            if index + 1 < len(caption_rows):
                next_top = caption_rows[index + 1][2]
            crop_top = y1 + 0.04
            crop_bottom = min(next_top - 0.05, crop_top + DEFAULT_CROP_HEIGHT_IN)
            crop_below = True
            if crop_bottom - crop_top >= MIN_CROP_HEIGHT_IN:
                image_bytes = _crop_png(
                    png_bytes,
                    left=crop_left,
                    top=crop_top,
                    right=crop_right,
                    bottom=crop_bottom,
                    page_width_in=page_width,
                    page_height_in=page_height,
                )
            else:
                image_bytes = None

        if not image_bytes:
            logger.info(
                "Empty/header crop for %s on page %s — skipped",
                label,
                page_number,
            )
            continue

        seen_labels.add(label)
        recovered.append(
            LayoutFigure(
                id=f"recovered-{page_number}-{label.replace(' ', '')}",
                page=page_number,
                polygon=[
                    crop_left,
                    crop_top,
                    crop_right,
                    crop_top,
                    crop_right,
                    crop_bottom,
                    crop_left,
                    crop_bottom,
                ],
                caption=label,
                confidence=0.8 if crop_below else 0.82,
                image_bytes=image_bytes,
                mime_type="image/png",
                fig_label=label,
            )
        )
        logger.info(
            "Recovered figure %s on page %s (%s bytes, %s)",
            label,
            page_number,
            len(image_bytes),
            "below" if crop_below else "above",
        )

    return recovered


def question_needs_figure(text: str) -> bool:
    blob = text or ""
    if FIG_LABEL_LINE_RE.search(blob):
        return True
    return bool(
        re.search(
            r"\b(following graph|number line|shaded part|as shown|diagram|figure|"
            r"circuit|ray diagram|free[- ]body|fbd)\b",
            blob,
            re.IGNORECASE,
        )
    )
