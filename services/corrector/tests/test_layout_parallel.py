import asyncio

import app.question_setup_pipeline as qsp
from app.azure_layout import LayoutDocumentResult, LayoutFigure, LayoutTable
from app.schemas import UploadFileMeta


def _fake_result(name: str) -> LayoutDocumentResult:
    return LayoutDocumentResult(
        pages=[],
        content=f"content-{name}",
        figures=[LayoutFigure(id="1", page=1)],
        tables=[LayoutTable(page=1, row_count=1, column_count=1, markdown="| a |")],
    )


def test_run_layout_pages_preserves_page_order(monkeypatch):
    async def fake_analyze_layout(data, *, content_type, filename="document"):
        # Page 1 finishes LAST to prove order comes from input, not finish time.
        await asyncio.sleep(0.02 if filename == "p1" else 0)
        return _fake_result(filename)

    monkeypatch.setattr(qsp, "analyze_layout", fake_analyze_layout)
    pages = [
        UploadFileMeta(filename="p1", content_type="application/pdf", data=b"1"),
        UploadFileMeta(filename="p2", content_type="application/pdf", data=b"2"),
        UploadFileMeta(filename="p3", content_type="application/pdf", data=b"3"),
    ]
    doc = asyncio.run(qsp.run_layout_pages(pages))
    assert doc.content == "content-p1\n\ncontent-p2\n\ncontent-p3"
    assert [fig.page for fig in doc.figures] == [1, 2, 3]
    assert [fig.id for fig in doc.figures] == ["1", "2", "3"]
    assert [table.page for table in doc.tables] == [1, 2, 3]
    assert [page.page for page in doc.pages] == [1, 2, 3]
