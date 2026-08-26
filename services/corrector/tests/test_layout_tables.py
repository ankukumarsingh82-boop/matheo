import httpx

from app.azure_layout import (
    LAYOUT_CONNECT_TIMEOUT_SCHEDULE_S,
    LayoutDocumentResult,
    LayoutTable,
    _is_retryable_layout_error,
    _table_to_markdown,
    layout_connect_timeout_for_attempt,
)
from app.layout_pipeline import insert_tables_in_reading_order, linearize_layout_document


def test_table_to_markdown_escapes_pipes_in_cells():
    md = _table_to_markdown(
        {
            "rowCount": 2,
            "columnCount": 2,
            "cells": [
                {"rowIndex": 0, "columnIndex": 0, "content": "Tally"},
                {"rowIndex": 0, "columnIndex": 1, "content": "Count"},
                {"rowIndex": 1, "columnIndex": 0, "content": "||||/"},
                {"rowIndex": 1, "columnIndex": 1, "content": "5"},
            ],
        }
    )
    assert r"\|\|\|\|/" in md
    assert md.splitlines()[0].count("|") >= 3


def test_insert_tables_in_reading_order_before_later_questions():
    content = "Q1. Intro paragraph.\n\nQ2. After the table.\n"
    table = LayoutTable(
        page=1,
        row_count=2,
        column_count=2,
        markdown="| A | B |\n| --- | --- |\n| 1 | 2 |",
        span_offset=len("Q1. Intro paragraph.\n"),
    )
    body = insert_tables_in_reading_order(content, [table])
    assert body.index("[TABLE]") < body.index("Q2.")
    assert body.index("Q1.") < body.index("[TABLE]")
    assert "[/TABLE]" in body


def test_linearize_does_not_dump_tables_only_at_eof():
    content = "Q7. A pictograph.\n\nQ8. Later question.\n"
    layout = LayoutDocumentResult(
        pages=[],
        content=content,
        figures=[],
        tables=[
            LayoutTable(
                page=1,
                row_count=2,
                column_count=2,
                markdown="| Activity | Symbols |\n| --- | --- |\n| Drawing | ●● |",
                span_offset=len("Q7. A pictograph.\n"),
            )
        ],
    )
    paper = linearize_layout_document(layout)
    assert paper.text.index("[TABLE]") < paper.text.index("Q8.")


def test_layout_connect_timeout_is_retryable():
    assert _is_retryable_layout_error(httpx.ConnectTimeout("timed out"))
    assert not _is_retryable_layout_error(RuntimeError("Azure layout analyze failed (400)"))


def test_layout_default_schedule():
    assert LAYOUT_CONNECT_TIMEOUT_SCHEDULE_S == [8.0, 14.0, 25.0]


def test_layout_connect_timeout_escalates_and_clamps():
    assert layout_connect_timeout_for_attempt(1) == 8.0
    assert layout_connect_timeout_for_attempt(2) == 14.0
    assert layout_connect_timeout_for_attempt(3) == 25.0
    assert layout_connect_timeout_for_attempt(10) == 25.0
