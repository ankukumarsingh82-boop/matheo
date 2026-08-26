import io

from PIL import Image, ImageDraw

from app.azure_layout import LayoutFigure
from app.figure_binding_v2 import bind_figures, recrop_bound_figure, unbound_figures
from app.segmenter import Segment


def _seg(number: int, y_start: float, y_end: float, page: int = 2) -> Segment:
    return Segment(
        number=number,
        page_start=page,
        page_end=page,
        y_start=y_start,
        y_end=y_end,
        content_start=0,
        content_end=10,
    )


def _fig(page: int, y: float, fig_id: str = "1") -> LayoutFigure:
    return LayoutFigure(
        id=fig_id,
        page=page,
        polygon=[1.0, y - 0.2, 3.0, y - 0.2, 3.0, y + 0.2, 1.0, y + 0.2],
    )


def test_binds_center_to_containing_segment() -> None:
    q11 = _seg(11, 3.5, 5.5)
    q12 = _seg(12, 5.5, 7.0)
    figure = _fig(2, 4.2, "circle")
    bound = bind_figures([q11, q12], [figure])
    assert bound[11] == [figure]
    assert bound[12] == []


def test_boundary_tie_goes_to_segment_above() -> None:
    q11 = _seg(11, 3.5, 5.5)
    q12 = _seg(12, 5.5, 7.0)
    figure = _fig(2, 5.5, "on-boundary")
    bound = bind_figures([q11, q12], [figure])
    assert bound[11] == [figure]
    assert bound[12] == []


def test_flagged_gap_segment_still_receives_figure() -> None:
    q27 = _seg(27, 1.0, 3.0, page=1)
    q28 = Segment(
        number=28,
        page_start=1,
        page_end=1,
        y_start=3.0,
        y_end=5.0,
        content_start=0,
        content_end=10,
        flagged=True,
    )
    q29 = _seg(29, 5.0, 7.0, page=1)
    figure = _fig(1, 4.0, "gap-fig")
    bound = bind_figures([q27, q28, q29], [figure])
    assert bound[28] == [figure]


def test_letterhead_above_first_anchor_is_unbound() -> None:
    q1 = _seg(1, 1.5, 4.0, page=1)
    letterhead = _fig(1, 0.4, "logo")
    bound = bind_figures([q1], [letterhead])
    assert bound[1] == []
    assert unbound_figures([letterhead], bound) == [letterhead]


def test_recrop_intersects_segment_x_and_marks_band() -> None:
    q11 = _seg(11, 3.5, 5.5)
    q11.page_width = 8.5
    q11.page_height = 11.0
    figure = _fig(2, 4.2, "circle")
    image = Image.new("RGB", (850, 1100), (255, 255, 255))
    draw = ImageDraw.Draw(image)
    draw.rectangle([80, 380, 320, 520], fill=(10, 10, 10))
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    cropped = recrop_bound_figure(figure, q11, buf.getvalue(), marks_band=(6.1, 6.5))
    assert cropped
    assert figure.image_bytes == cropped
    result = Image.open(io.BytesIO(cropped))
    assert result.width < 850


def test_binding_independent_of_figure_list_order() -> None:
    q11 = _seg(11, 3.5, 5.5)
    q12 = _seg(12, 5.5, 7.0)
    a = _fig(2, 4.2, "a")
    b = _fig(2, 6.0, "b")
    forward = bind_figures([q11, q12], [a, b])
    backward = bind_figures([q11, q12], [b, a])
    assert [fig.id for fig in forward[11]] == [fig.id for fig in backward[11]]
    assert [fig.id for fig in forward[12]] == [fig.id for fig in backward[12]]
