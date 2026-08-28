from app.azure_layout import (
    LayoutFigure,
    LayoutPageResult,
    LayoutTable,
    layout_from_analyze_result,
    normalize_pixel_pages,
)


def _pixel_page(page: int = 1) -> LayoutPageResult:
    return LayoutPageResult(
        page=page,
        width=960.0,
        height=1280.0,
        text="",
        unit="pixel",
        lines=[{"content": "1. Question", "polygon": [158, 96, 400, 96, 400, 120, 158, 120]}],
        words=[{"content": "1.", "polygon": [158, 96, 175, 96, 175, 120, 158, 120]}],
    )


def test_pixel_page_scaled_to_pseudo_inches() -> None:
    page = _pixel_page()
    figure = LayoutFigure(id="1", page=1, polygon=[100, 300, 400, 300, 400, 500, 100, 500])
    table = LayoutTable(
        page=1,
        row_count=1,
        column_count=1,
        markdown="",
        polygon=[10, 10, 20, 10, 20, 20, 10, 20],
    )
    page.figures = [figure]
    page.tables = [table]
    normalize_pixel_pages([page], [figure], [table])
    scale = 8.5 / 960.0
    assert page.unit == "inch"
    assert abs(page.width - 8.5) < 1e-9
    assert abs(page.height - 1280.0 * scale) < 1e-9
    assert abs(page.words[0]["polygon"][0] - 158 * scale) < 1e-9
    assert abs(figure.polygon[1] - 300 * scale) < 1e-9
    assert abs(table.polygon[0] - 10 * scale) < 1e-9
    # Shared figure/table objects on the page must not be scaled twice.
    assert page.figures[0].polygon == figure.polygon
    assert page.tables[0].polygon == table.polygon


def test_inch_page_untouched() -> None:
    page = _pixel_page()
    page.unit = "inch"
    page.width = 8.5
    page.height = 11.0
    before = [c for c in page.words[0]["polygon"]]
    normalize_pixel_pages([page], [], [])
    assert page.words[0]["polygon"] == before
    assert page.width == 8.5
    assert page.unit == "inch"


def test_layout_from_analyze_result_normalizes_pixel_pages() -> None:
    result = layout_from_analyze_result(
        {
            "content": "1. Question",
            "pages": [
                {
                    "pageNumber": 1,
                    "width": 960,
                    "height": 1280,
                    "unit": "pixel",
                    "lines": [
                        {
                            "content": "1. Question",
                            "polygon": [158, 96, 400, 96, 400, 120, 158, 120],
                        }
                    ],
                    "words": [
                        {
                            "content": "1.",
                            "polygon": [158, 96, 175, 96, 175, 120, 158, 120],
                        }
                    ],
                }
            ],
            "figures": [
                {
                    "id": "fig1",
                    "boundingRegions": [
                        {
                            "pageNumber": 1,
                            "polygon": [100, 300, 400, 300, 400, 500, 100, 500],
                        }
                    ],
                }
            ],
            "tables": [],
        }
    )
    page = result.pages[0]
    scale = 8.5 / 960.0
    assert page.unit == "inch"
    assert abs(page.width - 8.5) < 1e-9
    assert abs(page.words[0]["polygon"][0] - 158 * scale) < 1e-9
    assert abs(result.figures[0].polygon[0] - 100 * scale) < 1e-9
