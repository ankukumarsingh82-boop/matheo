import asyncio
import sys
from pathlib import Path

from app.ocr import ocr_files
from app.schemas import UploadFileMeta
from app.utils import prepare_answer_sheet_ocr_for_extraction
from app.answer_slicer import slice_answer_sheet, _find_question_headers


async def main(pdf_path: str) -> None:
    data = Path(pdf_path).read_bytes()
    files = [UploadFileMeta(filename="test.pdf", content_type="application/pdf", data=data)]
    _, agg = await ocr_files(files, document_type="answer_sheet")
    cleaned = prepare_answer_sheet_ocr_for_extraction(agg.text)
    headers = _find_question_headers(cleaned)
    print("OCR length", len(cleaned))
    print("Headers found:", headers)
    print("--- first 2000 chars ---")
    print(cleaned[:2000])
    print("--- slices ---")
    slices = slice_answer_sheet(cleaned, [])
    for key, value in sorted(slices.items(), key=lambda item: (len(item[0]), item[0])):
        print(f"KEY={key!r} len={len(value)}")
        print(value[:200])
        print("---")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1]))
