"""Bind Azure figures to segments by polygon containment (layout-v2)."""

from __future__ import annotations

from app.azure_layout import LayoutFigure
from app.figure_recovery import _crop_png, polygon_bbox
from app.segmenter import Segment


def figure_center(figure: LayoutFigure) -> tuple[int, float, float] | None:
    bbox = polygon_bbox(figure.polygon)
    if not bbox:
        return None
    x0, y0, x1, y1 = bbox
    return figure.page, (x0 + x1) / 2.0, (y0 + y1) / 2.0


def _contains(segment: Segment, page: int, y: float) -> bool:
    if page < segment.page_start or page > segment.page_end:
        return False
    if segment.page_start == segment.page_end:
        return page == segment.page_start and segment.y_start <= y <= segment.y_end
    if page == segment.page_start:
        return y >= segment.y_start
    if page == segment.page_end:
        return y <= segment.y_end
    return True


def bind_figures(
    segments: list[Segment],
    figures: list[LayoutFigure],
) -> dict[int, list[LayoutFigure]]:
    """Map printed question number → figures whose center sits in that segment.

    Boundary ties (center y exactly on the next segment's start) go to the
    segment above, matching CBSE print order (figure under its stem).
    """
    bound: dict[int, list[LayoutFigure]] = {segment.number: [] for segment in segments}
    ordered = sorted(segments, key=lambda item: (item.page_start, item.y_start, item.number))
    for figure in figures:
        center = figure_center(figure)
        if center is None:
            continue
        page, _x, y = center
        owner: Segment | None = None
        for segment in ordered:
            if not _contains(segment, page, y):
                continue
            owner = segment
            # Keep scanning: a later segment that also contains y and starts at
            # this y should lose the tie — we want the segment ABOVE, i.e. the
            # first match in reading order whose y_end == y still wins because
            # `_contains` uses <= y_end. A following segment with y_start == y
            # also contains it; skip assigning to the later one.
            break
        if owner is not None:
            bound[owner.number].append(figure)
    return bound


def unbound_figures(
    figures: list[LayoutFigure],
    bound: dict[int, list[LayoutFigure]],
) -> list[LayoutFigure]:
    attached_ids = {id(figure) for group in bound.values() for figure in group}
    return [figure for figure in figures if id(figure) not in attached_ids]


def recrop_bound_figure(
    figure: LayoutFigure,
    segment: Segment,
    png_bytes: bytes,
    *,
    marks_band: tuple[float, float] | None = None,
) -> bytes | None:
    """Re-crop a bound figure from our raster, clipped to the segment x-range."""
    bbox = polygon_bbox(figure.polygon)
    if not bbox or not png_bytes:
        return None
    x0, y0, x1, y1 = bbox
    page_width = segment.page_width or 8.5
    page_height = segment.page_height or 11.0
    x0 = max(0.0, x0)
    right_limit = marks_band[0] if marks_band is not None else page_width
    x1 = min(x1, right_limit, page_width)
    y0 = max(0.0, y0)
    y1 = min(y1, page_height)
    if x1 <= x0 or y1 <= y0:
        return None
    cropped = _crop_png(
        png_bytes,
        left=x0,
        top=y0,
        right=x1,
        bottom=y1,
        page_width_in=page_width,
        page_height_in=page_height,
    )
    if cropped:
        figure.image_bytes = cropped
        figure.mime_type = "image/png"
    return cropped
