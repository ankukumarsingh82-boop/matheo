from app.azure_layout import LayoutPageResult
from app.marks_column import cross_check_marks, extract_marks, learn_marks_band
from app.segmenter import SectionInfo, Segment, layout_from_pages
from tests.test_segmenter import line


def _page_with_marks() -> LayoutPageResult:
    lines = []
    y = 1.0
    for index, mark in enumerate([1, 1, 1, 2, 2, 2, 3, 3, 3, 3]):
        lines.append(line(str(mark), 6.3, y + index * 0.4, width=0.3, height=0.18))
        lines.append(line(f"option digit {index}", 4.0, y + index * 0.4 + 0.05, width=0.4, height=0.18))
    return LayoutPageResult(page=1, width=7.0, height=10.0, text="", lines=lines)


def test_learn_marks_band_right_column() -> None:
    band = learn_marks_band([_page_with_marks()])
    assert band is not None
    lo, hi = band
    assert lo < 6.3 < hi
    assert 6.1 <= lo <= 6.4
    assert 6.2 <= hi <= 6.6


def test_extract_marks_q11_shape() -> None:
    stem = line("11. In the adjoining figure PA and PB", 0.85, 3.0, width=4.5)
    mark = line("1", 6.3, 3.0, width=0.3, height=0.2)
    segment = Segment(
        number=11,
        page_start=1,
        page_end=1,
        y_start=3.0,
        y_end=5.0,
        content_start=0,
        content_end=80,
        lines=[stem, mark],
        page_width=7.0,
        page_height=10.0,
    )
    marks, excluded = extract_marks(segment, (6.1, 6.5))
    assert marks == 1
    assert mark in excluded


def test_option_digit_immune() -> None:
    label = line("(D) 6", 1.0, 4.0, width=0.8, height=0.2)
    digit = line("6", 4.0, 4.0, width=0.3, height=0.2)
    segment = Segment(
        number=1,
        page_start=1,
        page_end=1,
        y_start=3.5,
        y_end=5.0,
        content_start=0,
        content_end=40,
        lines=[label, digit],
        page_width=7.0,
        page_height=10.0,
    )
    marks, excluded = extract_marks(segment, (3.8, 4.3))
    assert marks is None
    assert excluded == []


def test_no_band_means_no_stripping() -> None:
    pages = [
        LayoutPageResult(
            page=1,
            width=7.0,
            height=10.0,
            text="typed worksheet",
            lines=[line("1. A typed question without a marks column", 0.85, 1.0)],
        )
    ]
    assert learn_marks_band(pages) is None
    segment = Segment(
        number=1,
        page_start=1,
        page_end=1,
        y_start=1.0,
        y_end=2.0,
        content_start=0,
        content_end=10,
        lines=pages[0].lines,
    )
    assert extract_marks(segment, None) == (None, [])


def test_or_duplicate_marks_keep_one_value() -> None:
    branch_a = line("23. (a) Solve", 0.85, 3.0, width=4.0)
    mark_a = line("2", 6.3, 3.2, width=0.3, height=0.2)
    branch_b = line("(b) In a pair of angles", 0.85, 4.0, width=4.0)
    mark_b = line("2", 6.3, 4.2, width=0.3, height=0.2)
    segment = Segment(
        number=23,
        page_start=1,
        page_end=1,
        y_start=3.0,
        y_end=5.0,
        content_start=0,
        content_end=80,
        lines=[branch_a, mark_a, branch_b, mark_b],
        page_width=7.0,
        page_height=10.0,
    )
    marks, excluded = extract_marks(segment, (6.1, 6.5))
    assert marks == 2
    assert mark_a in excluded and mark_b in excluded


def test_case_study_mixed_marks_are_summed() -> None:
    stem = line("36. Sports day passage", 0.85, 1.0, width=4.0)
    m1 = line("1", 6.3, 2.0, width=0.3, height=0.2)
    m2 = line("1", 6.3, 2.5, width=0.3, height=0.2)
    m3 = line("2", 6.3, 3.2, width=0.3, height=0.2)
    segment = Segment(
        number=36,
        page_start=1,
        page_end=1,
        y_start=1.0,
        y_end=4.0,
        content_start=0,
        content_end=80,
        lines=[stem, m1, m2, m3],
        page_width=7.0,
        page_height=10.0,
    )
    marks, excluded = extract_marks(segment, (6.1, 6.5))
    assert marks == 4
    assert excluded == [m1, m2, m3]


def test_cross_check_marks_mismatch() -> None:
    sections = [SectionInfo(label="C", marks_per_question=3, question_range=(26, 31))]
    assert cross_check_marks(3, sections, 26) == []
    assert cross_check_marks(2, sections, 26) == ["Marks mismatch vs section header"]
