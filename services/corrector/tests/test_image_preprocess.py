"""Tests for the colour-preserving student-photo preprocess."""

from __future__ import annotations

import io

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.image_preprocess import (
    ImagePreprocessError,
    _estimate_skew_degrees,
    _to_gray,
    preprocess_student_image,
)
from app.main import app


def _png_bytes(image: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", image)
    assert ok
    return buf.tobytes()


def _decode(png: bytes) -> np.ndarray:
    decoded = cv2.imdecode(np.frombuffer(png, dtype=np.uint8), cv2.IMREAD_COLOR)
    assert decoded is not None
    return decoded


def _ruled_page(
    width: int = 800,
    height: int = 1000,
    margin: int = 120,
    *,
    paper: tuple[int, int, int] = (235, 235, 235),
) -> np.ndarray:
    """Notebook-like page: long ruled lines plus darker text bars."""
    page = np.full((height, width, 3), paper, dtype=np.uint8)
    for y in range(margin, height - margin, 40):
        cv2.line(page, (margin, y), (width - margin, y), (170, 170, 170), 1)
    for y in range(margin + 20, height - margin, 80):
        cv2.rectangle(page, (margin + 20, y), (width - margin - 40, y + 8), (40, 40, 40), -1)
    return page


def _on_dark_table(page: np.ndarray, pad: int = 150) -> np.ndarray:
    h, w = page.shape[:2]
    canvas = np.full((h + 2 * pad, w + 2 * pad, 3), 35, dtype=np.uint8)
    canvas[pad : pad + h, pad : pad + w] = page
    return canvas


def test_preprocess_rejects_empty():
    with pytest.raises(ImagePreprocessError, match="empty"):
        preprocess_student_image(b"")


def test_preprocess_rejects_invalid_bytes():
    with pytest.raises(ImagePreprocessError, match="decode"):
        preprocess_student_image(b"not-an-image")


def test_preprocess_keeps_ink_colour():
    """Blue student pen and red teacher marks must stay distinguishable."""
    page = _ruled_page(width=900, height=1100, margin=150, paper=(205, 220, 240))
    # Blue-dominant pen strokes (BGR) and red-dominant teacher marks.
    for y in range(250, 800, 60):
        cv2.rectangle(page, (200, y), (700, y + 12), (150, 45, 35), -1)
    cv2.circle(page, (760, 400), 60, (35, 45, 175), 6)

    result = preprocess_student_image(_png_bytes(_on_dark_table(page)))
    decoded = _decode(result.png_bytes)

    assert decoded.ndim == 3 and decoded.shape[2] == 3
    blue = decoded[:, :, 0].astype(np.int16)
    green = decoded[:, :, 1].astype(np.int16)
    red = decoded[:, :, 2].astype(np.int16)
    assert int(((blue - red) > 40).sum()) > 2000
    assert int(((red - blue) > 40).sum()) > 200
    # Warm paper cast is neutralised toward white.
    assert float(np.mean(_to_gray(decoded))) > 190
    assert int(np.mean(green)) > 0  # green channel present, i.e. not a gray copy


def test_preprocess_whitens_paper_without_boosting_faint_marks():
    """Bleed-through must stay faint instead of being pushed toward ink."""
    page = _ruled_page(width=900, height=1100, margin=150)
    # Faint back-side bleed-through.
    for y in range(300, 900, 70):
        cv2.rectangle(page, (500, y), (820, y + 10), (205, 205, 205), -1)

    result = preprocess_student_image(_png_bytes(page))
    assert result.meta["outputMode"] == "color_document"
    assert "scanner_whiten" in result.meta["steps"]
    for removed in ("clahe", "denoise", "ruled_line_attenuation", "red_restore"):
        assert removed not in result.meta["steps"]

    gray = _to_gray(_decode(result.png_bytes))
    # Paper is driven to clean white...
    assert float(np.percentile(gray, 60)) > 240
    # ...real ink stays dark...
    assert float(gray.min()) < 70
    # ...and the faint marks are still faint, not promoted into ink range.
    faint = gray[(gray > 120) & (gray < 250)]
    assert faint.size > 0
    assert float(np.median(faint)) > 150


def test_preprocess_flattens_uneven_lighting():
    """A shadow across the sheet must not survive as a grey half-page.

    This is what the local background estimate buys over a global curve: the
    divisor tracks the shadow, so both halves land on the same white.
    """
    page = _ruled_page(width=900, height=1100, margin=150)
    width = page.shape[1]
    ramp = np.linspace(0.45, 1.0, width, dtype=np.float32)
    shaded = np.clip(page.astype(np.float32) * ramp[None, :, None], 0, 255).astype(np.uint8)

    before = _to_gray(shaded)
    result = preprocess_student_image(_png_bytes(shaded))
    after = _to_gray(_decode(result.png_bytes))

    def paper_level(gray: np.ndarray, lo: float, hi: float) -> float:
        band = gray[:, int(gray.shape[1] * lo) : int(gray.shape[1] * hi)]
        return float(np.percentile(band, 90))

    gap_before = abs(paper_level(before, 0.0, 0.25) - paper_level(before, 0.75, 1.0))
    gap_after = abs(paper_level(after, 0.0, 0.25) - paper_level(after, 0.75, 1.0))
    assert gap_before > 80
    assert gap_after < 15
    # Both sides end up as white paper rather than mid grey.
    assert paper_level(after, 0.0, 0.25) > 240


def test_preprocess_neutralises_warm_light_on_ink():
    """Tungsten light makes every stroke red-dominant; ink should come out neutral."""
    page = _ruled_page(width=900, height=1100, margin=150, paper=(255, 255, 255))
    # Mid-tone strokes, as ballpoint photographs: near-black ink carries no cast.
    for y in range(250, 900, 60):
        cv2.rectangle(page, (200, y), (700, y + 12), (120, 120, 120), -1)
    # Warm illuminant: blue attenuated far more than red.
    warm = np.clip(page.astype(np.float32) * np.array([0.62, 0.80, 0.95]), 0, 255).astype(np.uint8)

    result = preprocess_student_image(_png_bytes(warm))
    decoded = _decode(result.png_bytes)
    gray = _to_gray(decoded)
    ink = gray < 150
    assert int(ink.sum()) > 500
    blue = decoded[:, :, 0].astype(np.int16)[ink]
    red = decoded[:, :, 2].astype(np.int16)[ink]

    warm_gray = _to_gray(warm)
    warm_ink = warm_gray < 150
    warm_bias = float(
        (warm[:, :, 2].astype(np.int16)[warm_ink] - warm[:, :, 0].astype(np.int16)[warm_ink]).mean()
    )
    bias = float((red - blue).mean())
    assert warm_bias > 15
    assert abs(bias) < warm_bias / 2


def test_preprocess_does_not_tilt_a_straight_page():
    page = _ruled_page(width=800, height=1000, margin=100)
    result = preprocess_student_image(_png_bytes(page))
    assert result.meta["skewDegrees"] == 0.0
    assert "deskew_skipped" in result.meta["steps"]


def test_preprocess_deskews_mild_rotation():
    page = _ruled_page(width=800, height=1000, margin=100)
    h, w = page.shape[:2]
    center = (w / 2.0, h / 2.0)
    matrix = cv2.getRotationMatrix2D(center, 5.0, 1.0)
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

    before = abs(_estimate_skew_degrees(_to_gray(rotated)))
    result = preprocess_student_image(_png_bytes(rotated))
    after = abs(_estimate_skew_degrees(_to_gray(_decode(result.png_bytes))))
    assert before > 1.0
    assert after < before
    assert after < 1.5


def test_preprocess_honours_exif_orientation_exactly_once():
    """A sideways-tagged photo must come out upright, not double-rotated."""
    from PIL import Image

    page = _ruled_page(width=400, height=600, margin=60)
    pil = Image.fromarray(cv2.cvtColor(page, cv2.COLOR_BGR2RGB))
    exif = pil.getexif()
    exif[274] = 6  # rotate 90 clockwise
    buf = io.BytesIO()
    pil.save(buf, format="JPEG", exif=exif, quality=95)

    result = preprocess_student_image(buf.getvalue())
    assert result.meta["exifOrientation"] == 6
    assert result.meta["width"] > result.meta["height"]


def test_preprocess_reports_missing_exif_as_normal():
    result = preprocess_student_image(_png_bytes(_ruled_page(width=400, height=500)))
    assert result.meta["exifOrientation"] == 1
    assert result.meta["height"] > result.meta["width"]


def test_preprocess_resizes_long_edge():
    page = _ruled_page(width=3000, height=4000, margin=200)
    result = preprocess_student_image(_png_bytes(page), max_long_edge=1000)
    assert result.meta["resized"] is True
    assert max(result.meta["width"], result.meta["height"]) <= 1000


def test_preprocess_early_resizes_oversized_decode():
    page = _ruled_page(width=3000, height=4000, margin=200)
    result = preprocess_student_image(_png_bytes(page), max_long_edge=2048)
    assert "resize_long_edge" in result.meta["steps"]
    assert max(result.meta["width"], result.meta["height"]) <= 2048


def test_preprocess_does_not_early_resize_small_photo():
    page = _ruled_page(width=800, height=1000, margin=80)
    result = preprocess_student_image(_png_bytes(page), max_long_edge=2048)
    assert "resize_long_edge" not in result.meta["steps"]
    assert result.meta["resized"] is False


def test_preprocess_crops_dark_surroundings():
    page = _ruled_page(width=700, height=900, margin=90)
    result = preprocess_student_image(_png_bytes(_on_dark_table(page, pad=160)))
    assert result.meta["cropped"] is True
    assert result.meta["cropMode"] in {"page_warp", "paper_bbox_crop"}
    # Output tracks the sheet (700x900), not the padded canvas (1020x1220).
    assert abs(result.meta["width"] - 700) < 60
    assert abs(result.meta["height"] - 900) < 60
    gray = _to_gray(_decode(result.png_bytes))
    # Table pixels are gone: just inside the edge is paper, not dark wood.
    # (The page boundary itself may keep a pixel-wide rim from the warp.)
    ring = np.concatenate([gray[6, :], gray[-7, :], gray[:, 6], gray[:, -7]])
    assert float(np.median(ring)) > 200


def test_endpoint_returns_downloadable_png():
    page = _ruled_page()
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
    page = _ruled_page()
    client = TestClient(app)
    response = client.post(
        "/corrector/preprocess-preview?debug=1",
        files={"image": ("sheet.png", io.BytesIO(_png_bytes(page)), "image/png")},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["meta"]["outputMode"] == "color_document"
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
