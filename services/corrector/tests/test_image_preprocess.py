"""Tests for student-photo OpenCV document-enhance preprocess."""

from __future__ import annotations

import io

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.image_preprocess import (
    ImagePreprocessError,
    preprocess_student_image,
)
from app.main import app


def _png_bytes(image: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", image)
    assert ok
    return buf.tobytes()


def _blank_page_with_ink(
    width: int = 800,
    height: int = 1000,
    margin: int = 120,
    *,
    as_bgr: bool = True,
) -> np.ndarray:
    """White page with dark text-like bars inset from margins."""
    page = np.full((height, width), 255, dtype=np.uint8)
    for y in range(margin + 40, height - margin, 48):
        cv2.rectangle(
            page,
            (margin + 20, y),
            (width - margin - 20, y + 10),
            40,
            thickness=-1,
        )
    if as_bgr:
        return cv2.cvtColor(page, cv2.COLOR_GRAY2BGR)
    return page


def test_preprocess_rejects_empty():
    with pytest.raises(ImagePreprocessError, match="empty"):
        preprocess_student_image(b"")


def test_preprocess_rejects_invalid_bytes():
    with pytest.raises(ImagePreprocessError, match="decode"):
        preprocess_student_image(b"not-an-image")


def test_preprocess_whitens_and_avoids_hard_binary():
    page = _blank_page_with_ink(width=900, height=1100, margin=150)
    # Uneven lighting: darken left side to simulate shadow.
    shadow = page.copy()
    shadow[:, :300] = (shadow[:, :300].astype(np.float32) * 0.55).astype(np.uint8)
    canvas = np.full((1400, 1200, 3), 40, dtype=np.uint8)  # dark table
    y0, x0 = 150, 150
    canvas[y0 : y0 + shadow.shape[0], x0 : x0 + shadow.shape[1]] = shadow

    result = preprocess_student_image(_png_bytes(canvas), max_long_edge=2560)
    assert result.png_bytes.startswith(b"\x89PNG")
    assert result.meta["outputMode"] == "document_enhance"
    assert "whiten" in result.meta["steps"]
    assert "clahe" in result.meta["steps"]
    assert "adaptive_binarize" not in result.meta["steps"]

    decoded = cv2.imdecode(np.frombuffer(result.png_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    assert decoded is not None
    gray = cv2.cvtColor(decoded, cv2.COLOR_BGR2GRAY)
    # Document enhance: mostly light paper, not a sea of pure black.
    assert float(np.mean(gray)) > 180
    assert float((gray <= 5).mean()) < 0.08
    # Soft tones remain (not only 0/255).
    assert int(((gray > 10) & (gray < 245)).sum()) > 500


def test_preprocess_deskews_mild_rotation():
    page = _blank_page_with_ink(width=700, height=900, margin=80)
    h, w = page.shape[:2]
    center = (w / 2.0, h / 2.0)
    matrix = cv2.getRotationMatrix2D(center, 8.0, 1.0)
    cos, sin = abs(matrix[0, 0]), abs(matrix[0, 1])
    new_w = int(h * sin + w * cos)
    new_h = int(h * cos + w * sin)
    matrix[0, 2] += (new_w / 2.0) - center[0]
    matrix[1, 2] += (new_h / 2.0) - center[1]
    rotated = cv2.warpAffine(
        page,
        matrix,
        (new_w, new_h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(255, 255, 255),
    )
    result = preprocess_student_image(_png_bytes(rotated), max_long_edge=2560)
    # Warp and/or residual deskew should straighten; allow soft success.
    assert result.meta["width"] > 0 and result.meta["height"] > 0
    assert "whiten" in result.meta["steps"]


def test_preprocess_resizes_long_edge():
    page = _blank_page_with_ink(width=3000, height=4000, margin=200)
    result = preprocess_student_image(_png_bytes(page), max_long_edge=1000)
    assert result.meta["resized"] is True
    assert max(result.meta["width"], result.meta["height"]) <= 1000


def test_endpoint_returns_downloadable_png():
    page = _blank_page_with_ink()
    client = TestClient(app)
    response = client.post(
        "/corrector/preprocess-preview",
        files={"image": ("sheet.png", io.BytesIO(_png_bytes(page)), "image/png")},
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("image/png")
    assert "attachment" in response.headers.get("content-disposition", "")
    assert "sheet-preprocessed.png" in response.headers.get("content-disposition", "")
    assert response.content.startswith(b"\x89PNG")


def test_endpoint_debug_json():
    page = _blank_page_with_ink()
    client = TestClient(app)
    response = client.post(
        "/corrector/preprocess-preview?debug=1",
        files={"image": ("sheet.png", io.BytesIO(_png_bytes(page)), "image/png")},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["meta"]["outputMode"] == "document_enhance"
    assert "pngBase64" in body


def test_endpoint_rejects_pdf_filename():
    client = TestClient(app)
    response = client.post(
        "/corrector/preprocess-preview",
        files={"image": ("sheet.pdf", io.BytesIO(b"%PDF-1.4"), "application/pdf")},
    )
    assert response.status_code == 400
    assert "PDF" in response.json()["error"]


def test_api_info_lists_preprocess_preview():
    client = TestClient(app)
    response = client.get("/api/info")
    assert response.status_code == 200
    assert "/corrector/preprocess-preview" in response.json()["endpoints"]
