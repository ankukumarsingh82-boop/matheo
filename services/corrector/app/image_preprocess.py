"""OpenCV preprocess for student answer-sheet photos (preview + homework OCR).

Document-scan pipeline (not hard binarize):
  decode → page warp (or bbox fallback) → deskew → whiten → CLAHE → denoise
  → light ruled-line attenuation → mild red restore → long-edge resize → PNG.

Preview usage (local corrector on :8030)::

    curl -sS -X POST "http://127.0.0.1:8030/corrector/preprocess-preview" \\
      -F "image=@/path/to/student.jpg" \\
      -o student-preprocessed.png

Optional debug JSON (meta + base64 PNG)::

    curl -sS -X POST "http://127.0.0.1:8030/corrector/preprocess-preview?debug=1" \\
      -F "image=@/path/to/student.jpg"
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any

import cv2
import numpy as np

logger = logging.getLogger(__name__)

DEFAULT_MAX_LONG_EDGE = 2560
_MIN_SKEW_APPLY_DEG = 0.3
_MAX_SKEW_APPLY_DEG = 45.0
_CROP_PAD_FRAC = 0.03
_MIN_CONTENT_AREA_FRAC = 0.02
_RULED_LINE_STRENGTH = 0.35  # 0 = off; keep conservative so digits survive
_RED_RESTORE_STRENGTH = 0.55


@dataclass
class PreprocessResult:
    png_bytes: bytes
    meta: dict[str, Any] = field(default_factory=dict)


class ImagePreprocessError(ValueError):
    """Invalid or unusable image input."""


def _decode_image(data: bytes) -> np.ndarray:
    if not data:
        raise ImagePreprocessError("empty image bytes")
    arr = np.frombuffer(data, dtype=np.uint8)
    image = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if image is None:
        raise ImagePreprocessError("could not decode image; use JPEG, PNG, or WebP")
    return image


def _to_gray(image: np.ndarray) -> np.ndarray:
    if len(image.shape) == 2:
        return image
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)


def _order_quad_points(pts: np.ndarray) -> np.ndarray:
    """Return points as TL, TR, BR, BL."""
    pts = pts.reshape(4, 2).astype(np.float32)
    ordered = np.zeros((4, 2), dtype=np.float32)
    s = pts.sum(axis=1)
    ordered[0] = pts[np.argmin(s)]  # TL
    ordered[2] = pts[np.argmax(s)]  # BR
    diff = np.diff(pts, axis=1).reshape(-1)
    ordered[1] = pts[np.argmin(diff)]  # TR
    ordered[3] = pts[np.argmax(diff)]  # BL
    return ordered


def _quad_dims(ordered: np.ndarray) -> tuple[int, int]:
    (tl, tr, br, bl) = ordered
    width_a = float(np.linalg.norm(br - bl))
    width_b = float(np.linalg.norm(tr - tl))
    height_a = float(np.linalg.norm(tr - br))
    height_b = float(np.linalg.norm(tl - bl))
    width = max(int(round(max(width_a, width_b))), 1)
    height = max(int(round(max(height_a, height_b))), 1)
    return width, height


def _detect_page_quad(bgr: np.ndarray) -> np.ndarray | None:
    """Find a 4-point paper contour, or None if unstable."""
    h, w = bgr.shape[:2]
    scale = 1.0
    work = bgr
    max_side = max(h, w)
    if max_side > 1400:
        scale = 1400.0 / max_side
        work = cv2.resize(bgr, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    wh, ww = work.shape[:2]

    gray = _to_gray(work)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)

    # Light-paper mask (helps vs dark table / hand).
    hsv = cv2.cvtColor(work, cv2.COLOR_BGR2HSV)
    value = hsv[:, :, 2]
    sat = hsv[:, :, 1]
    paper_mask = ((value > 90) & (sat < 90)).astype(np.uint8) * 255
    paper_mask = cv2.morphologyEx(
        paper_mask,
        cv2.MORPH_CLOSE,
        cv2.getStructuringElement(cv2.MORPH_RECT, (21, 21)),
        iterations=2,
    )

    edges = cv2.Canny(blur, 40, 140)
    edges = cv2.bitwise_or(edges, cv2.Canny(paper_mask, 50, 150))
    edges = cv2.dilate(edges, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)), iterations=1)

    contours, _ = cv2.findContours(edges, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        contours, _ = cv2.findContours(paper_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None

    page_area = float(wh * ww)
    best: np.ndarray | None = None
    best_area = 0.0
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:15]:
        area = float(cv2.contourArea(contour))
        if area < page_area * 0.18 or area > page_area * 0.99:
            continue
        peri = cv2.arcLength(contour, True)
        approx = cv2.approxPolyDP(contour, 0.02 * peri, True)
        if len(approx) != 4 or not cv2.isContourConvex(approx):
            # Fallback: min-area rectangle as a soft quad.
            rect = cv2.minAreaRect(contour)
            box = cv2.boxPoints(rect)
            approx = box.reshape(4, 1, 2)
            # Only accept minAreaRect if contour already fills most of that box.
            if area < page_area * 0.25:
                continue
        approx_area = float(cv2.contourArea(approx))
        if approx_area > best_area:
            best_area = approx_area
            best = approx.reshape(4, 2)

    if best is None:
        return None

    ordered = _order_quad_points(best)
    # Reject degenerate / near-collinear quads.
    width, height = _quad_dims(ordered)
    if width < 40 or height < 40:
        return None
    aspect = width / float(height)
    if aspect < 0.35 or aspect > 2.8:
        return None

    if scale != 1.0:
        ordered = ordered / scale
    return ordered.astype(np.float32)


def _warp_page(bgr: np.ndarray, quad: np.ndarray) -> np.ndarray:
    ordered = _order_quad_points(quad)
    width, height = _quad_dims(ordered)
    # Slight pad so strokes near edges are not clipped after warp.
    dst = np.array(
        [
            [0, 0],
            [width - 1, 0],
            [width - 1, height - 1],
            [0, height - 1],
        ],
        dtype=np.float32,
    )
    matrix = cv2.getPerspectiveTransform(ordered, dst)
    return cv2.warpPerspective(
        bgr,
        matrix,
        (width, height),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(255, 255, 255),
    )


def _content_bbox_crop_bgr(bgr: np.ndarray) -> tuple[np.ndarray, bool, tuple[int, int, int, int] | None]:
    """Axis-aligned fallback crop when page quad detection fails."""
    gray = _to_gray(bgr)
    h, w = gray.shape[:2]
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, thresh = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (25, 25))
    closed = cv2.morphologyEx(thresh, cv2.MORPH_CLOSE, kernel, iterations=2)
    closed = cv2.dilate(closed, kernel, iterations=2)

    ys, xs = np.where(closed > 0)
    if len(xs) == 0 or len(ys) == 0:
        return bgr, False, None

    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    bw, bh = x1 - x0, y1 - y0
    if float(bw * bh) < (h * w * _MIN_CONTENT_AREA_FRAC):
        return bgr, False, None

    pad_x = max(2, int(bw * _CROP_PAD_FRAC))
    pad_y = max(2, int(bh * _CROP_PAD_FRAC))
    x0 = max(0, x0 - pad_x)
    y0 = max(0, y0 - pad_y)
    x1 = min(w, x1 + pad_x)
    y1 = min(h, y1 + pad_y)
    if x1 - x0 < 8 or y1 - y0 < 8:
        return bgr, False, None
    if (x1 - x0) * (y1 - y0) > (h * w * 0.96):
        return bgr, False, None

    return bgr[y0:y1, x0:x1], True, (x0, y0, x1, y1)


def _extract_page(bgr: np.ndarray) -> tuple[np.ndarray, str, dict[str, Any]]:
    """Perspective-warp the notebook page, or fall back to content bbox."""
    try:
        quad = _detect_page_quad(bgr)
        if quad is not None:
            warped = _warp_page(bgr, quad)
            # Sanity: warped page should not be tiny vs source.
            if warped.size > 0 and min(warped.shape[:2]) >= 64:
                return warped, "page_warp", {"quad": quad.reshape(-1).tolist()}
    except Exception as exc:  # noqa: BLE001
        logger.warning("page warp failed; trying content bbox: %s", exc)

    try:
        cropped, did_crop, bbox = _content_bbox_crop_bgr(bgr)
        if did_crop:
            return cropped, "content_bbox_crop", {"cropBox": list(bbox) if bbox else None}
    except Exception as exc:  # noqa: BLE001
        logger.warning("content bbox crop failed; using full frame: %s", exc)

    return bgr, "crop_skipped", {"cropBox": None}


def _estimate_skew_degrees(gray: np.ndarray) -> float:
    """Estimate page skew in degrees (positive = counter-clockwise)."""
    h, w = gray.shape[:2]
    scale = 1.0
    max_side = max(h, w)
    work = gray
    if max_side > 1600:
        scale = 1600.0 / max_side
        work = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)

    blur = cv2.GaussianBlur(work, (5, 5), 0)
    edges = cv2.Canny(blur, 50, 150, apertureSize=3)
    lines = cv2.HoughLinesP(
        edges,
        rho=1,
        theta=np.pi / 180,
        threshold=80,
        minLineLength=max(40, int(min(work.shape[:2]) * 0.15)),
        maxLineGap=20,
    )
    if lines is None or len(lines) == 0:
        return 0.0

    pts = np.asarray(lines).reshape(-1, 4)
    angles: list[float] = []
    for x1, y1, x2, y2 in pts:
        x1, y1, x2, y2 = int(x1), int(y1), int(x2), int(y2)
        if x2 == x1 and y2 == y1:
            continue
        angle = float(np.degrees(np.arctan2(y2 - y1, x2 - x1)))
        if abs(angle) > 45:
            angle = angle - 90.0 if angle > 0 else angle + 90.0
        if abs(angle) <= _MAX_SKEW_APPLY_DEG:
            angles.append(angle)
    if not angles:
        return 0.0
    return float(np.median(angles))


def _rotate_bound(image: np.ndarray, angle_deg: float, fill: int | tuple[int, ...] = 255) -> np.ndarray:
    if abs(angle_deg) < 1e-6:
        return image
    h, w = image.shape[:2]
    center = (w / 2.0, h / 2.0)
    matrix = cv2.getRotationMatrix2D(center, angle_deg, 1.0)
    cos = abs(matrix[0, 0])
    sin = abs(matrix[0, 1])
    new_w = int(h * sin + w * cos)
    new_h = int(h * cos + w * sin)
    matrix[0, 2] += (new_w / 2.0) - center[0]
    matrix[1, 2] += (new_h / 2.0) - center[1]
    if len(image.shape) == 2:
        border_value: int | tuple[int, ...] = int(fill) if not isinstance(fill, tuple) else int(fill[0])
    else:
        border_value = fill if isinstance(fill, tuple) else (fill, fill, fill)
    return cv2.warpAffine(
        image,
        matrix,
        (new_w, new_h),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=border_value,
    )


def _deskew_bgr(bgr: np.ndarray) -> tuple[np.ndarray, float]:
    try:
        skew = _estimate_skew_degrees(_to_gray(bgr))
        apply = -skew
        if abs(apply) < _MIN_SKEW_APPLY_DEG or abs(apply) > _MAX_SKEW_APPLY_DEG:
            return bgr, 0.0
        return _rotate_bound(bgr, apply, fill=(255, 255, 255)), float(apply)
    except Exception as exc:  # noqa: BLE001
        logger.warning("deskew failed; skipping: %s", exc)
        return bgr, 0.0


def _whiten_background(gray: np.ndarray) -> np.ndarray:
    """Lift shadows / paper tint via morphological background estimate."""
    h, w = gray.shape[:2]
    # Kernel scales with page size so close() captures lighting, not strokes.
    k = max(25, int(min(h, w) * 0.04))
    if k % 2 == 0:
        k += 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    background = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, kernel)
    background = cv2.GaussianBlur(background, (0, 0), sigmaX=max(3.0, k / 6.0))
    background = np.maximum(background, 1)
    # Division normalizes illumination toward white paper.
    whitened = cv2.divide(gray, background, scale=255.0)
    return whitened


def _apply_clahe(gray: np.ndarray) -> np.ndarray:
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    return clahe.apply(gray)


def _denoise_gray(gray: np.ndarray) -> np.ndarray:
    # Mild denoise — strong NLMeans is slow and can smear handwriting.
    return cv2.fastNlMeansDenoising(gray, None, h=6, templateWindowSize=7, searchWindowSize=21)


def _attenuate_ruled_lines(gray: np.ndarray, strength: float = _RULED_LINE_STRENGTH) -> np.ndarray:
    """Softly lift horizontal notebook rules without erasing handwriting."""
    if strength <= 0:
        return gray
    strength = float(np.clip(strength, 0.0, 1.0))
    h, w = gray.shape[:2]
    # Long thin horizontal kernel matches ruled lines better than short strokes.
    kx = max(25, int(w * 0.08))
    if kx % 2 == 0:
        kx += 1
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (kx, 1))
    # Black-hat: dark horizontal structures on light paper.
    hat = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, kernel)
    # Cap so thick handwriting strokes are not fully removed.
    _, thin = cv2.threshold(hat, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    # Keep only relatively short-height components by eroding vertically.
    thin = cv2.erode(thin, cv2.getStructuringElement(cv2.MORPH_RECT, (1, 2)), iterations=1)
    boost = (hat.astype(np.float32) * (thin.astype(np.float32) / 255.0) * strength)
    lifted = np.clip(gray.astype(np.float32) + boost, 0, 255).astype(np.uint8)
    return lifted


def _restore_red_marks(bgr_warped: np.ndarray, gray_enhanced: np.ndarray) -> np.ndarray:
    """Rebuild mild color: gray base + restored teacher-red peaks."""
    base = cv2.cvtColor(gray_enhanced, cv2.COLOR_GRAY2BGR)
    if bgr_warped.shape[:2] != gray_enhanced.shape[:2]:
        bgr_warped = cv2.resize(
            bgr_warped,
            (gray_enhanced.shape[1], gray_enhanced.shape[0]),
            interpolation=cv2.INTER_LINEAR,
        )
    b, g, r = cv2.split(bgr_warped)
    # Red-ish where R dominates and is reasonably saturated.
    red_score = r.astype(np.int16) - np.maximum(g.astype(np.int16), b.astype(np.int16))
    mask = (red_score > 28) & (r > 70)
    if not np.any(mask):
        return base

    out = base.astype(np.float32)
    # Pull red channel up / green-blue down slightly on mark pixels.
    strength = _RED_RESTORE_STRENGTH
    out[:, :, 2] = np.where(
        mask,
        np.clip(out[:, :, 2] * (1.0 - strength) + r.astype(np.float32) * strength, 0, 255),
        out[:, :, 2],
    )
    out[:, :, 1] = np.where(
        mask,
        np.clip(out[:, :, 1] * (1.0 - 0.35 * strength) + g.astype(np.float32) * (0.35 * strength), 0, 255),
        out[:, :, 1],
    )
    out[:, :, 0] = np.where(
        mask,
        np.clip(out[:, :, 0] * (1.0 - 0.45 * strength) + b.astype(np.float32) * (0.25 * strength), 0, 255),
        out[:, :, 0],
    )
    return out.astype(np.uint8)


def _resize_long_edge(image: np.ndarray, max_long_edge: int) -> tuple[np.ndarray, bool]:
    if max_long_edge <= 0:
        return image, False
    h, w = image.shape[:2]
    long_edge = max(h, w)
    if long_edge <= max_long_edge:
        return image, False
    scale = max_long_edge / float(long_edge)
    new_w = max(1, int(round(w * scale)))
    new_h = max(1, int(round(h * scale)))
    resized = cv2.resize(image, (new_w, new_h), interpolation=cv2.INTER_AREA)
    return resized, True


def _encode_png(image: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".png", image)
    if not ok:
        raise ImagePreprocessError("failed to encode PNG")
    return buf.tobytes()


def preprocess_student_image(
    data: bytes,
    *,
    max_long_edge: int = DEFAULT_MAX_LONG_EDGE,
) -> PreprocessResult:
    """Document-enhance a student photo and return PNG bytes + meta.

    Hard failures only for empty/undecodable input. Optional OpenCV steps
    degrade gracefully so homework OCR can almost always get an enhanced PNG.
    """
    steps: list[str] = ["decode"]
    bgr = _decode_image(data)

    page, crop_step, crop_meta = _extract_page(bgr)
    steps.append(crop_step)

    deskewed, skew_applied = _deskew_bgr(page)
    if abs(skew_applied) >= _MIN_SKEW_APPLY_DEG:
        steps.append("deskew")
    else:
        steps.append("deskew_skipped")

    gray = _to_gray(deskewed)

    try:
        whitened = _whiten_background(gray)
        steps.append("whiten")
    except Exception as exc:  # noqa: BLE001
        logger.warning("whiten failed; using gray: %s", exc)
        whitened = gray
        steps.append("whiten_skipped")

    try:
        contrasted = _apply_clahe(whitened)
        steps.append("clahe")
    except Exception as exc:  # noqa: BLE001
        logger.warning("clahe failed; skipping: %s", exc)
        contrasted = whitened
        steps.append("clahe_skipped")

    try:
        denoised = _denoise_gray(contrasted)
        steps.append("denoise")
    except Exception as exc:  # noqa: BLE001
        logger.warning("denoise failed; skipping: %s", exc)
        denoised = contrasted
        steps.append("denoise_skipped")

    lined = denoised
    if _RULED_LINE_STRENGTH > 0:
        try:
            lined = _attenuate_ruled_lines(denoised, _RULED_LINE_STRENGTH)
            steps.append("ruled_line_attenuation")
        except Exception as exc:  # noqa: BLE001
            logger.warning("ruled-line attenuation failed; skipping: %s", exc)
            steps.append("ruled_line_attenuation_skipped")

    try:
        color = _restore_red_marks(deskewed, lined)
        steps.append("red_restore")
    except Exception as exc:  # noqa: BLE001
        logger.warning("red restore failed; using gray base: %s", exc)
        color = cv2.cvtColor(lined, cv2.COLOR_GRAY2BGR)
        steps.append("red_restore_skipped")

    try:
        final, did_resize = _resize_long_edge(color, max_long_edge)
        if did_resize:
            steps.append("resize_long_edge")
    except Exception as exc:  # noqa: BLE001
        logger.warning("resize failed; using full size: %s", exc)
        final, did_resize = color, False
        steps.append("resize_skipped")

    png_bytes = _encode_png(final)
    h, w = final.shape[:2]
    meta: dict[str, Any] = {
        "width": w,
        "height": h,
        "skewDegrees": round(skew_applied, 3),
        "cropped": crop_step != "crop_skipped",
        "cropMode": crop_step,
        "cropBox": crop_meta.get("cropBox"),
        "resized": did_resize,
        "maxLongEdge": max_long_edge,
        "steps": steps,
        "pngBytes": len(png_bytes),
        "outputMode": "document_enhance",
    }
    logger.info(
        "preprocess ok mode=document_enhance skew=%.2f crop=%s size=%sx%s bytes=%s",
        skew_applied,
        crop_step,
        w,
        h,
        len(png_bytes),
    )
    return PreprocessResult(png_bytes=png_bytes, meta=meta)
