from app.azure_layout import LayoutPageResult, normalize_pixel_pages
from app.segmenter import layout_from_pages, segment_document


def line(text: str, x: float, y: float, page: int = 1, offset: int = 0, width: float = 2.0, height: float = 0.2):
    return {
        "content": text,
        "polygon": [x, y, x + width, y, x + width, y + height, x, y + height],
        "spans": [{"offset": offset, "length": len(text)}],
    }


def _page(lines, page: int = 1, width: float = 7.0, height: float = 10.0) -> LayoutPageResult:
    return LayoutPageResult(
        page=page,
        width=width,
        height=height,
        text="\n".join(item["content"] for item in lines),
        lines=lines,
    )


def test_happy_path_three_anchors_ignores_option_and_footer() -> None:
    lines = [
        line("1. First question", 0.85, 1.0, offset=0),
        line("2. Second question", 0.85, 2.0, offset=20),
        line("3. Third question", 0.85, 3.0, offset=40),
        line("(A) 4", 1.2, 3.4, offset=60),
        line("15 | Page", 3.0, 9.5, offset=80),
    ]
    layout = layout_from_pages([_page(lines)])
    segments, _sections = segment_document(layout)
    assert [segment.number for segment in segments] == [1, 2, 3]


def test_gap_recovers_missing_28() -> None:
    lines = [
        line("26. Prove that cot theta = 0", 0.85, 1.0),
        line("27. In the adjoining figure", 0.85, 3.0),
        line("29. Find the zeroes", 0.85, 6.0),
        line("30. Next", 0.85, 8.0),
    ]
    layout = layout_from_pages([_page(lines)])
    segments, _ = segment_document(layout)
    numbers = [segment.number for segment in segments]
    assert numbers == [26, 27, 28, 29, 30]
    flagged = next(segment for segment in segments if segment.number == 28)
    q27 = next(segment for segment in segments if segment.number == 27)
    assert flagged.flagged is True
    assert (flagged.y_start, flagged.y_end) == (q27.y_start, q27.y_end)


def test_misread_23_dropped_then_gap_recovers_28() -> None:
    lines = [
        line("26. First", 0.85, 1.0),
        line("27. Second", 0.85, 2.5),
        line("23. Misread of 28", 0.85, 4.5),
        line("29. Fourth", 0.85, 6.5),
        line("30. Fifth", 0.85, 8.0),
    ]
    layout = layout_from_pages([_page(lines)])
    segments, _ = segment_document(layout)
    numbers = [segment.number for segment in segments]
    assert 23 not in numbers
    assert 28 in numbers
    recovered = next(segment for segment in segments if segment.number == 28)
    assert recovered.flagged is True
    assert recovered.y_start <= 4.5 <= recovered.y_end or recovered.y_start >= 2.5


def test_section_header_harvested_and_excluded() -> None:
    lines = [
        line("1. Q one", 0.85, 1.0),
        line("2. Q two", 0.85, 2.0),
        line("SECTION – C", 0.85, 3.5),
        line("This section has 6 short answer type questions of 3 marks each.", 0.9, 3.8),
        line("26. Prove", 0.85, 4.5),
        line("27. Next", 0.85, 6.0),
    ]
    layout = layout_from_pages([_page(lines)])
    segments, sections = segment_document(layout)
    assert any(section.label == "C" and section.marks_per_question == 3 for section in sections)
    blob = " ".join(
        str(line.get("content") or "")
        for segment in segments
        for line in segment.lines
    )
    assert "SECTION" not in blob
    assert "This section has" not in blob


def test_section_ranges_do_not_span_prior_questions() -> None:
    lines = [
        line("SECTION – A", 0.85, 0.4),
        line("This section consists of 20 multiple choice questions of 1 mark each.", 0.9, 0.6),
        line("1. Q one", 0.85, 1.0),
        line("2. Q two", 0.85, 2.0),
        line("SECTION – C", 0.85, 3.5),
        line("This section has 6 short answer type questions of 3 marks each.", 0.9, 3.8),
        line("26. Prove", 0.85, 4.5),
        line("27. Next", 0.85, 6.0),
    ]
    layout = layout_from_pages([_page(lines)])
    segments, sections = segment_document(layout)
    by_label = {section.label: section for section in sections}
    assert by_label["A"].question_range == (1, 2)
    assert by_label["C"].question_range == (26, 27)
    assert [segment.number for segment in segments] == [1, 2, 26, 27]


def test_last_question_on_page_does_not_swallow_next_page() -> None:
    page1 = _page(
        [
            line("1. First", 0.85, 1.0, offset=0),
            line("2. Last on page 1", 0.85, 5.0, offset=20),
            line("2 body", 0.85, 6.0, offset=40),
        ],
        page=1,
    )
    page2 = _page(
        [
            line("3. First on page 2", 0.85, 1.0, offset=60),
            line("3 body", 0.85, 2.0, offset=80),
        ],
        page=2,
    )
    layout = layout_from_pages([page1, page2])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [1, 2, 3]
    q2 = next(segment for segment in segments if segment.number == 2)
    q3 = next(segment for segment in segments if segment.number == 3)
    q2_text = " ".join(str(item.get("content") or "") for item in q2.lines)
    q3_text = " ".join(str(item.get("content") or "") for item in q3.lines)
    assert "Last on page 1" in q2_text
    assert "First on page 2" not in q2_text
    assert "First on page 2" in q3_text
    assert q2.page_end == 2
    assert q3.page_start == 2


def test_too_few_anchors_returns_empty() -> None:
    lines = [
        line("1. Only one", 0.85, 1.0),
        line("2. Only two", 0.85, 2.0),
    ]
    layout = layout_from_pages([_page(lines)])
    segments, sections = segment_document(layout)
    assert segments == []
    assert sections == []


def word(
    text: str,
    x: float,
    y: float,
    offset: int = 0,
    width: float = 0.3,
    height: float = 0.15,
):
    return {
        "content": text,
        "polygon": [x, y, x + width, y, x + width, y + height, x, y + height],
        "span": {"offset": offset, "length": len(text)},
    }


def test_word_anchors_survive_merged_lines() -> None:
    # DI glued "(D) irrational number 4. Which..." into one line, but words are separate.
    lines = [
        line("3. sqrt(0.4) is a/an", 0.85, 1.0, offset=0),
        line(
            "(A) natural number (B) integer (C) rational number (D) irrational number 4. Which of the following",
            0.85,
            2.0,
            offset=25,
        ),
        line("5. Next question", 0.85, 4.0, offset=150),
    ]
    words = [
        word("3.", 0.85, 1.0, offset=0),
        word("4.", 0.85, 3.0, offset=100),
        word("5.", 0.85, 4.0, offset=150),
    ]
    page = _page(lines)
    page.words = words
    layout = layout_from_pages([page])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [3, 4, 5]
    q3 = segments[0]
    assert q3.y_end == 3.0  # ends at word-anchor 4, not at a line boundary


def test_line_fallback_when_no_words() -> None:
    lines = [
        line("1. First question", 0.85, 1.0, offset=0),
        line("2. Second question", 0.85, 2.0, offset=20),
        line("3. Third question", 0.85, 3.0, offset=40),
    ]
    layout = layout_from_pages([_page(lines)])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [1, 2, 3]


def test_gap_placeholder_does_not_stretch_previous_segment() -> None:
    # 33 missing between 32 and 34: segment 32 must end at anchor 34, not page bottom.
    lines = [
        line("32. Data question", 0.85, 3.55, offset=0),
        line("34. Pencil question", 0.85, 7.94, offset=200),
        line("35. Cube question", 0.85, 9.5, offset=400),
    ]
    layout = layout_from_pages([_page(lines, height=11.7)])
    segments, _ = segment_document(layout)
    numbers = [segment.number for segment in segments]
    assert numbers == [32, 33, 34, 35]
    q32 = next(s for s in segments if s.number == 32)
    q33 = next(s for s in segments if s.number == 33)
    assert q32.y_end == 7.94
    assert q33.flagged is True
    assert (q33.y_start, q33.y_end) == (q32.y_start, q32.y_end)


def test_split_number_word_then_dot_word() -> None:
    lines = [
        line("10. A", 0.85, 1.0, offset=0),
        line("11. B", 0.85, 2.0, offset=10),
        line("12. C", 0.85, 3.0, offset=20),
    ]
    words = [
        word("10", 0.85, 1.0, offset=0),
        word(".", 1.05, 1.0, offset=2),
        word("11.", 0.85, 2.0, offset=10),
        word("12.", 0.85, 3.0, offset=20),
    ]
    page = _page(lines)
    page.words = words
    layout = layout_from_pages([page])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [10, 11, 12]


def _pixel_anchor(number: int, x: float, y: float, offset: int):
    """Word + line pair matching the class-6 photo dump (960x1280 pixels)."""
    label = f"{number}."
    body = f"{label} Question {number}"
    return (
        {
            "content": label,
            "polygon": [x, y, x + 20, y, x + 20, y + 24, x, y + 24],
            "span": {"offset": offset, "length": len(label)},
        },
        {
            "content": body,
            "polygon": [x, y, x + 240, y, x + 240, y + 24, x, y + 24],
            "spans": [{"offset": offset, "length": len(body)}],
        },
    )


def _photo_pages(*, q8_x: float = 145.0) -> list[LayoutPageResult]:
    # Real geometry from extract-debug 20260826-162215 (unit=pixel, 960x1280).
    # Dump Q8 was at x=92; after 8.5/960 scaling that is 0.81" vs a ~1.40" median
    # (0.59" > LEFT_BAND_PAD_IN). Use the page-1 column (x=145, same as Q6) for
    # the eight-anchor continuation case; the dump x is covered separately.
    anchors = [
        (1, 158, 96, 0, 1),
        (2, 159, 151, 40, 1),
        (3, 159, 204, 80, 1),
        (4, 160, 257, 120, 1),
        (5, 161, 477, 160, 1),
        (6, 145, 848, 200, 1),
        (7, 144, 877, 240, 1),
        (8, q8_x, 591, 280, 2),
    ]
    pages: dict[int, LayoutPageResult] = {}
    for number, x, y, offset, page_num in anchors:
        word_dict, line_dict = _pixel_anchor(number, x, y, offset)
        page = pages.get(page_num)
        if page is None:
            page = LayoutPageResult(
                page=page_num,
                width=960.0,
                height=1280.0,
                text="",
                unit="pixel",
                lines=[],
                words=[],
            )
            pages[page_num] = page
        page.words.append(word_dict)
        page.lines.append(line_dict)
        page.text = "\n".join(item["content"] for item in page.lines)
    return [pages[1], pages[2]]


def test_pixel_unit_photo_drops_anchors_without_normalize() -> None:
    # Per-page banding is not a substitute for inch scaling: page-1 pixel
    # band is still 0.5px (median 159), so Q1 at 158 and Q4–Q7 drop. Page 2's
    # singleton 8. survives the sparse guard, and greedy keeps 8 after 3.
    layout = layout_from_pages(_photo_pages())
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [2, 3, 8]


def test_pixel_unit_photo_keeps_eight_anchors_after_normalize() -> None:
    pages = _photo_pages()
    normalize_pixel_pages(pages, [], [])
    layout = layout_from_pages(pages)
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [1, 2, 3, 4, 5, 6, 7, 8]
    assert [segment.page_start for segment in segments] == [1, 1, 1, 1, 1, 1, 1, 2]
    q7 = next(segment for segment in segments if segment.number == 7)
    q8 = next(segment for segment in segments if segment.number == 8)
    assert q7.page_end == 2
    assert q8.page_start == 2


def test_pixel_unit_photo_dump_q8_kept_with_per_page_band() -> None:
    pages = _photo_pages(q8_x=92.0)
    normalize_pixel_pages(pages, [], [])
    layout = layout_from_pages(pages)
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [1, 2, 3, 4, 5, 6, 7, 8]
    assert segments[-1].page_start == 2
    q7 = next(segment for segment in segments if segment.number == 7)
    q8 = next(segment for segment in segments if segment.number == 8)
    assert q7.page_end == 2
    assert q8.page_start == 2


def test_teacher_pdf_shifted_margin_keeps_page2_column() -> None:
    # Inch-unit teacher PDF/scan: page 2 column is >0.5" from a combined median,
    # so a global band would drop 4–6. Per-page columns keep all six.
    page1 = _page(
        [
            line("1. First", 0.85, 1.0, offset=0),
            line("2. Second", 0.85, 2.0, offset=20),
            line("3. Third", 0.85, 3.0, offset=40),
        ],
        page=1,
        width=8.5,
        height=11.0,
    )
    page2 = _page(
        [
            line("4. Fourth", 2.0, 1.0, offset=60),
            line("5. Fifth", 2.0, 2.0, offset=80),
            line("6. Sixth", 2.0, 3.0, offset=100),
        ],
        page=2,
        width=8.5,
        height=11.0,
    )
    layout = layout_from_pages([page1, page2])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [1, 2, 3, 4, 5, 6]
    assert [segment.page_start for segment in segments] == [1, 1, 1, 2, 2, 2]


def test_sparse_guard_rejects_midpage_spurious_keeps_left_singleton() -> None:
    page1 = _page(
        [
            line("1. First", 0.85, 1.0, offset=0),
            line("2. Second", 0.85, 2.0, offset=20),
            line("3. Third", 0.85, 3.0, offset=40),
        ],
        page=1,
    )
    page2 = _page(
        [line("12. Formula residue", 4.2, 2.0, offset=60)],
        page=2,
    )
    page3 = _page(
        [
            line("4. Continuation", 0.8, 1.0, offset=80),
            line("4 body", 0.8, 2.0, offset=100),
        ],
        page=3,
    )
    layout = layout_from_pages([page1, page2, page3])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [1, 2, 3, 4]
    assert 12 not in [segment.number for segment in segments]
    q4 = next(segment for segment in segments if segment.number == 4)
    assert q4.page_start == 3


def test_line_anchor_24_space_paren_a() -> None:
    lines = [
        line("23. If AP and DQ are medians", 0.85, 1.0, offset=0),
        line("24 (A) A horse, a cow and a goat are tied", 0.85, 3.0, offset=40),
        line("25. A triangle ABC is drawn", 0.85, 6.0, offset=120),
    ]
    layout = layout_from_pages([_page(lines)])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [23, 24, 25]
    q24 = next(segment for segment in segments if segment.number == 24)
    assert q24.flagged is False
    blob = " ".join(str(item.get("content") or "") for item in q24.lines)
    assert "horse" in blob.lower()


def test_word_anchor_24_space_paren_a() -> None:
    lines = [
        line("23. Medians", 0.85, 1.0, offset=0),
        line("24 (A) A horse, a cow and a goat are tied", 0.85, 3.0, offset=40),
        line("25. Circumscribe", 0.85, 6.0, offset=120),
    ]
    words = [
        word("23.", 0.85, 1.0, offset=0),
        word("24", 0.85, 3.0, offset=40),
        word("(A)", 1.15, 3.0, offset=43),
        word("25.", 0.85, 6.0, offset=120),
    ]
    page = _page(lines)
    page.words = words
    layout = layout_from_pages([page])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [23, 24, 25]
    q24 = next(segment for segment in segments if segment.number == 24)
    assert q24.flagged is False
    assert q24.y_start == 3.0


def test_mcq_marks_one_plus_option_a_does_not_drop_left_column() -> None:
    """Right-column marks '1' + next word '(A)' must not steal the x-median."""
    lines = [
        line("10. Two coins are tossed", 0.85, 1.0, offset=0),
        line("11. In the adjoining figure, PA and PB are tangents", 0.85, 3.0, offset=40),
        line("12. The value of k is", 0.85, 6.0, offset=120),
    ]
    words = [
        word("10.", 0.85, 1.0, offset=0),
        word("1", 6.3, 1.0, offset=20),
        word("(A)", 6.6, 1.0, offset=22),
        word("11.", 0.85, 3.0, offset=40),
        word("1", 6.3, 3.0, offset=80),
        word("(A)", 6.6, 3.0, offset=82),
        word("12.", 0.85, 6.0, offset=120),
        word("1", 6.3, 6.0, offset=150),
        word("(A)", 6.6, 6.0, offset=152),
    ]
    page = _page(lines)
    page.words = words
    layout = layout_from_pages([page])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [10, 11, 12]
    q11 = next(segment for segment in segments if segment.number == 11)
    blob = " ".join(str(item.get("content") or "") for item in q11.lines)
    assert "tangent" in blob.lower()


def test_mcq_marks_pollution_does_not_skip_sequence() -> None:
    lines = [
        line("10. Probability", 0.85, 1.0, offset=0),
        line("11. PA and PB are tangents", 0.85, 3.0, offset=40),
        line("12. Next", 0.85, 6.0, offset=120),
    ]
    words = [
        word("10.", 0.85, 1.0, offset=0),
        word("11.", 0.85, 3.0, offset=40),
        word("1", 7.2, 3.0, offset=70),
        word("(A)", 7.5, 3.0, offset=72),
        word("12.", 0.85, 6.0, offset=120),
    ]
    page = _page(lines)
    page.words = words
    layout = layout_from_pages([page])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [10, 11, 12]


def test_gap_not_needed_when_loose_or_header_detected() -> None:
    lines = [
        line("23. Prove similarity", 0.85, 1.0, offset=0),
        line("24 (A) A horse, a cow and a goat", 0.85, 3.0, offset=40),
        line("OR", 2.4, 4.0, offset=80),
        line("(B) Find the area of the major segment", 0.85, 4.5, offset=90),
        line("25. Circumscribe a circle", 0.85, 7.0, offset=150),
    ]
    layout = layout_from_pages([_page(lines)])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [23, 24, 25]
    q24 = next(segment for segment in segments if segment.number == 24)
    assert q24.flagged is False


def test_zero_word_anchors_do_not_evict_real_question() -> None:
    page1 = _page(
        [
            line("27. First", 0.47, 1.0, offset=0),
            line("28. Charge at (-1 m, 0, 0)", 0.47, 3.0, offset=20),
        ],
        page=1,
        width=8.26,
        height=11.0,
    )
    page1.words = [
        word("27.", 0.47, 1.0, offset=0),
        word("28.", 0.47, 3.0, offset=20),
        word("0", 2.8, 3.5, offset=40),
        word(")", 3.0, 3.5, offset=42),
    ]
    page2 = _page(
        [line("29. A particle of mass m", 0.47, 2.0, offset=80)],
        page=2,
        width=8.26,
        height=11.0,
    )
    page2.words = [
        word("0", 2.84, 1.0, offset=60),
        word(")", 3.1, 1.0, offset=62),
        word("0", 7.2, 1.2, offset=64),
        word(")", 7.4, 1.2, offset=66),
        word("29.", 0.47, 2.0, offset=80),
    ]
    page3 = _page(
        [line("30. Photoelectric", 0.47, 1.0, offset=120)],
        page=3,
        width=8.26,
        height=11.0,
    )
    page3.words = [word("30.", 0.47, 1.0, offset=120)]
    layout = layout_from_pages([page1, page2, page3])
    segments, _ = segment_document(layout)
    numbers = [segment.number for segment in segments]
    assert 29 in numbers
    q29 = next(segment for segment in segments if segment.number == 29)
    assert q29.flagged is False
    assert q29.page_start == 2


def test_last_segment_extends_to_document_end() -> None:
    page1 = _page(
        [
            line("1. First", 0.85, 1.0, offset=0),
            line("2. Second", 0.85, 3.0, offset=20),
            line("3. Starts here", 0.85, 6.0, offset=40),
        ],
        page=1,
        height=10.0,
    )
    page2 = _page(
        [line("continuation of 3 and the OR alternative", 0.85, 1.0, offset=80)],
        page=2,
        height=11.5,
    )
    layout = layout_from_pages([page1, page2])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [1, 2, 3]
    last = next(segment for segment in segments if segment.number == 3)
    assert last.page_end == 2
    assert last.y_end == 11.5
    blob = " ".join(str(item.get("content") or "") for item in last.lines)
    assert "OR alternative" in blob


def test_boundary_line_attaches_to_next_segment() -> None:
    lines = [
        line("31. Circuit question", 0.85, 0.5, offset=0),
        line("32. (a) Using a phasor diagram, derive", 0.85, 1.232, offset=40),
        line("33. A small bulb", 0.85, 4.0, offset=80),
    ]
    words = [
        word("31.", 0.85, 0.5, offset=0),
        word("32.", 0.85, 1.2418, offset=40),
        word("33.", 0.85, 4.0, offset=80),
    ]
    page = _page(lines)
    page.words = words
    layout = layout_from_pages([page])
    segments, _ = segment_document(layout)
    assert [segment.number for segment in segments] == [31, 32, 33]
    q31 = next(segment for segment in segments if segment.number == 31)
    q32 = next(segment for segment in segments if segment.number == 32)
    q31_text = " ".join(str(item.get("content") or "") for item in q31.lines)
    q32_text = " ".join(str(item.get("content") or "") for item in q32.lines)
    assert "phasor" not in q31_text.lower()
    assert "phasor" in q32_text.lower()
