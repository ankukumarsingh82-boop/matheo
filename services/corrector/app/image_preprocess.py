"""OpenCV preprocess for student answer-sheet photos (preview + homework OCR).

Colour-preserving document-scanner pipeline:
  decode (EXIF-oriented by OpenCV) → page warp or paper crop → deskew
  → scanner whiten (local background division) → long-edge resize → PNG.

The consumer is a vision LLM, not a classical OCR engine. It reads ink colour
(blue pen vs pencil vs red teacher marks) and natural stroke shape, so no
grayscale conversion, local contrast (CLAHE), denoising or morphological line
removal happens here: those amplify paper texture and back-side bleed-through
into ghost strokes that get transcribed as real digits.

The tonal step mirrors what phone document scanners call "magic colour": each
channel is divided by its own locally-estimated paper brightness, which flattens
shadows and the warm cast of indoor light in one pass, then a gamma curve drives
paper to white while ink stays dark. Because the divisor is per channel it also
white-balances: ink in these photos measures R-dominant under tungsten light and
comes out neutral afterwards, so blue pen and red teacher marks stay separable.

Preview usage (local corrector on :8030)::

    curl -sS -X POST "http://127.0.0.1:8030/corrector/preprocess-preview" \\
      -F "image=@/path/to/student.jpg" \\
      -o student-preprocessed.png

Optional debug JSON (meta + base64 PNG)::

    curl -sS -X POST "http://127.0.0.1:8030/corrector/preprocess-preview?debug=1" \\
      -F "image=@/path/to/student.jpg"
"""

from __future__ import annotations

import io
import logging
from dataclasses import dataclass, field
from typing import Any

import cv2
import numpy as np

logger = logging.getLogger(__name__)

DEFAULT_MAX_LONG_EDGE = 2048
_MIN_SKEW_APPLY_DEG = 0.3
# Page skew larger than this is almost always a mis-estimate from diagram
# strokes rather than a genuinely tilted page.
_MAX_SKEW_APPLY_DEG = 15.0
# Hough lines further than this from horizontal are not ruled lines/text rows.
_SKEW_CANDIDATE_DEG = 20.0
_CROP_INSET_FRAC = 0.004
_MIN_CONTENT_AREA_FRAC = 0.02
# A row/column is page body once this share of it reads as paper; below that it
# is border junk. Tuned so the crop lands within a pixel of what a phone
# document scanner produces for the same photo.
_PAPER_EDGE_THRESHOLD = 0.65
# Never trim more than this from any one side: a genuinely dark page should
# survive rather than be eaten from the edges inward.
_MAX_MARGIN_TRIM_FRAC = 0.25
# A page corner closer than this (fraction of the short edge) to the frame edge
# means the sheet is cut off, so perspective warp is not trustworthy.
_QUAD_BORDER_MARGIN_FRAC = 0.015
# Scanner whiten. Tuned so the output matches a phone document scanner's
# "magic colour" render of the same two pages (paper at 255 for ~78% of pixels,
# ink below 60 for ~2%, saturated ink pixels ~1.4%).
# Paper brightness is estimated from this fraction of the page so the estimate
# spans whole shadow gradients rather than following individual strokes.
_BG_SCALE_FRAC = 0.12
_BG_MEDIAN_K = 5
# Ratio of pixel to local paper: at or above this the pixel *is* paper (white).
_WHITE_AT_RATIO = 1.0
_BLACK_AT_RATIO = 0.05
_TONE_GAMMA = 1.3
# Soft-threshold on saturation: division amplifies JPEG chroma noise on paper,
# so weak chroma is subtracted away and what survives is scaled back up. Red
# teacher marks and blue pen clear the knee; speckle does not.
_INK_SAT_KNEE = 30.0
_INK_SAT_BOOST = 2.2
_PAPER_NEUTRAL_VALUE = 200.0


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


def _exif_orientation(data: bytes) -> int:
    """Read the EXIF orientation tag (1-8), defaulting to 1 when absent.

    Reported for diagnostics only: ``cv2.imdecode`` already rotates by this tag
    unless ``IMREAD_IGNORE_ORIENTATION`` is passed, so rotating again here would
    put a portrait phone photo back on its side.
    """
    try:
        from PIL import ExifTags, Image

        with Image.open(io.BytesIO(data)) as img:
            exif = img.getexif()
        if not exif:
            return 1
        value = exif.get(ExifTags.Base.Orientation.value)
        orientation = int(value) if value is not None else 1
    except Exception as exc:  # noqa: BLE001 — orientation is best-effort
        logger.debug("EXIF orientation unavailable: %s", exc)
        return 1
    return orientation if 1 <= orientation <= 8 else 1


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


def _quad_corners_visible(quad: np.ndarray, shape: tuple[int, int]) -> bool:
    """True when every page corner sits inside the frame with a margin.

    A quad whose corners land on the frame edge means the sheet runs past the
    photo, so the "corners" are really crops of the frame. Warping to that quad
    invents perspective and tilt that were never in the page.
    """
    h, w = shape
    margin = max(4.0, min(h, w) * _QUAD_BORDER_MARGIN_FRAC)
    xs = quad[:, 0]
    ys = quad[:, 1]
    return bool(
        np.all(xs > margin)
        and np.all(xs < w - margin)
        and np.all(ys > margin)
        and np.all(ys < h - margin)
    )


def _trim_margin(profile: np.ndarray, threshold: float, max_frac: float) -> tuple[int, int]:
    """Walk in from both ends while the paper mask is sparse; return the span.

    Scanning inward from the edges (rather than taking the widest run above the
    threshold) matters because a densely written row also drops below the
    threshold — searching for a run would happily crop away the answers.
    """
    length = len(profile)
    limit = int(length * max_frac)
    low = 0
    while low < limit and profile[low] < threshold:
        low += 1
    high = length
    while high > length - limit and profile[high - 1] < threshold:
        high -= 1
    return low, high


def _paper_bbox_crop(bgr: np.ndarray) -> tuple[np.ndarray, bool, tuple[int, int, int, int] | None]:
    """Trim the non-paper border: fingers, book spine, table, dark edges.

    Used when the page runs past the frame, so there is no quad to warp to but
    the margins still hold junk that the whitening step would otherwise treat
    as page content when it estimates local paper brightness.
    """
    h, w = bgr.shape[:2]
    scale = 1.0
    work = bgr
    max_side = max(h, w)
    if max_side > 1400:
        scale = 1400.0 / max_side
        work = cv2.resize(bgr, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)

    hsv = cv2.cvtColor(work, cv2.COLOR_BGR2HSV)
    mask = ((hsv[:, :, 2] > 90) & (hsv[:, :, 1] < 90)).astype(np.uint8)
    mask = cv2.morphologyEx(
        mask, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (9, 9))
    )
    if float(mask.mean()) < _MIN_CONTENT_AREA_FRAC:
        return bgr, False, None

    cx0, cx1 = _trim_margin(mask.mean(axis=0), _PAPER_EDGE_THRESHOLD, _MAX_MARGIN_TRIM_FRAC)
    cy0, cy1 = _trim_margin(mask.mean(axis=1), _PAPER_EDGE_THRESHOLD, _MAX_MARGIN_TRIM_FRAC)

    x0, x1 = int(cx0 / scale), int(cx1 / scale)
    y0, y1 = int(cy0 / scale), int(cy1 / scale)

    # Inset slightly so the soft paper edge / shadow line is not kept.
    inset_x = max(1, int((x1 - x0) * _CROP_INSET_FRAC))
    inset_y = max(1, int((y1 - y0) * _CROP_INSET_FRAC))
    x0 = max(0, x0 + inset_x)
    y0 = max(0, y0 + inset_y)
    x1 = min(w, x1 - inset_x)
    y1 = min(h, y1 - inset_y)
    if x1 - x0 < 64 or y1 - y0 < 64:
        return bgr, False, None
    if (x1 - x0) >= w and (y1 - y0) >= h:
        return bgr, False, None

    return bgr[y0:y1, x0:x1], True, (x0, y0, x1, y1)


def _extract_page(bgr: np.ndarray) -> tuple[np.ndarray, str, dict[str, Any]]:
    """Rectify the sheet: perspective warp when trustworthy, else paper crop."""
    try:
        quad = _detect_page_quad(bgr)
        if quad is not None and _quad_corners_visible(quad, bgr.shape[:2]):
            warped = _warp_page(bgr, quad)
            # Sanity: warped page should not be tiny vs source.
            if warped.size > 0 and min(warped.shape[:2]) >= 64:
                return warped, "page_warp", {"quad": quad.reshape(-1).tolist()}
    except Exception as exc:  # noqa: BLE001
        logger.warning("page warp failed; trying paper bbox: %s", exc)

    try:
        cropped, did_crop, bbox = _paper_bbox_crop(bgr)
        if did_crop:
            return cropped, "paper_bbox_crop", {"cropBox": list(bbox) if bbox else None}
    except Exception as exc:  # noqa: BLE001
        logger.warning("paper bbox crop failed; using full frame: %s", exc)

    return bgr, "crop_skipped", {"cropBox": None}


def _weighted_median(values: np.ndarray, weights: np.ndarray) -> float:
    order = np.argsort(values)
    values = values[order]
    weights = weights[order]
    cumulative = np.cumsum(weights)
    half = cumulative[-1] / 2.0
    return float(values[int(np.searchsorted(cumulative, half))])


def _estimate_skew_degrees(gray: np.ndarray) -> float:
    """Estimate page skew from long, near-horizontal lines.

    Ruled lines and text rows carry the page angle; diagram rays and arrows do
    not, so candidates far from horizontal are dropped and the remaining
    angles are length-weighted so long ruled lines dominate.
    """
    h, w = gray.shape[:2]
    scale = 1.0
    max_side = max(h, w)
    work = gray
    if max_side > 1600:
        scale = 1600.0 / max_side
        work = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    work_h, work_w = work.shape[:2]

    blur = cv2.GaussianBlur(work, (5, 5), 0)
    edges = cv2.Canny(blur, 50, 150, apertureSize=3)
    lines = cv2.HoughLinesP(
        edges,
        rho=1,
        theta=np.pi / 180,
        threshold=100,
        minLineLength=max(60, int(work_w * 0.25)),
        maxLineGap=12,
    )
    if lines is None or len(lines) == 0:
        return 0.0

    segments = np.asarray(lines, dtype=np.float64).reshape(-1, 4)
    dx = segments[:, 2] - segments[:, 0]
    dy = segments[:, 3] - segments[:, 1]
    lengths = np.hypot(dx, dy)
    angles = np.degrees(np.arctan2(dy, dx))
    # Direction is irrelevant: fold to (-90, 90].
    angles = np.where(angles > 90.0, angles - 180.0, angles)
    angles = np.where(angles <= -90.0, angles + 180.0, angles)

    keep = (np.abs(angles) <= _SKEW_CANDIDATE_DEG) & (lengths > 0)
    if not np.any(keep):
        return 0.0
    angles = angles[keep]
    lengths = lengths[keep]
    # Require real evidence: total horizontal ink span of at least one page width.
    if float(lengths.sum()) < work_w:
        return 0.0
    return _weighted_median(angles, lengths)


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
        # Rotating by +theta shifts measured line angles by -theta (image y grows
        # downward), so the correction angle equals the measured skew.
        apply = _estimate_skew_degrees(_to_gray(bgr))
        if abs(apply) < _MIN_SKEW_APPLY_DEG or abs(apply) > _MAX_SKEW_APPLY_DEG:
            return bgr, 0.0
        return _rotate_bound(bgr, apply, fill=(255, 255, 255)), float(apply)
    except Exception as exc:  # noqa: BLE001
        logger.warning("deskew failed; skipping: %s", exc)
        return bgr, 0.0


def _estimate_paper_background(bgr: np.ndarray) -> np.ndarray:
    """Per-channel estimate of the paper brightness behind every pixel.

    Downsampling before the median is what makes this cheap and what makes it
    ignore strokes: at ~12% scale a pen line is thinner than the median kernel,
    so it is filtered out while shadows and page curvature survive.
    """
    h, w = bgr.shape[:2]
    small_w = max(32, int(w * _BG_SCALE_FRAC))
    small_h = max(32, int(h * _BG_SCALE_FRAC))
    small = cv2.resize(bgr, (small_w, small_h), interpolation=cv2.INTER_AREA)
    small = cv2.medianBlur(small, _BG_MEDIAN_K)
    small = cv2.GaussianBlur(small, (0, 0), sigmaX=max(1.0, small_w * 0.02))
    return cv2.resize(small, (w, h), interpolation=cv2.INTER_LINEAR)


def _scanner_whiten(bgr: np.ndarray) -> np.ndarray:
    """Document-scanner "magic colour": white paper, dark ink, colour kept.

    Dividing each channel by its own local paper brightness removes shadows,
    page curvature and the illuminant's colour cast together, so the gamma
    curve afterwards can push paper to pure white without also lifting faint
    bleed-through into readable ghost strokes.
    """
    if bgr.size == 0:
        return bgr
    background = np.maximum(_estimate_paper_background(bgr).astype(np.float32), 8.0)
    ratio = np.clip(bgr.astype(np.float32) / background, 0.0, 2.0)
    normalised = np.clip(
        (ratio - _BLACK_AT_RATIO) / (_WHITE_AT_RATIO - _BLACK_AT_RATIO), 0.0, 1.0
    )
    toned = (np.power(normalised, _TONE_GAMMA) * 255.0).astype(np.uint8)

    hsv = cv2.cvtColor(toned, cv2.COLOR_BGR2HSV).astype(np.float32)
    value = hsv[:, :, 2]
    # Full colour on ink, fading to neutral as a pixel approaches paper white.
    ink_weight = np.clip(
        (_PAPER_NEUTRAL_VALUE - value) / (_PAPER_NEUTRAL_VALUE * 0.55), 0.0, 1.0
    )
    saturation = np.maximum(hsv[:, :, 1] - _INK_SAT_KNEE, 0.0) * _INK_SAT_BOOST
    hsv[:, :, 1] = np.clip(saturation * ink_weight, 0.0, 255.0)
    return cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)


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
    """Rectify a student photo and return colour PNG bytes + meta.

    Hard failures only for empty/undecodable input. Optional OpenCV steps
    degrade gracefully so homework OCR can almost always get a usable PNG.
    """
    steps: list[str] = ["decode"]
    bgr = _decode_image(data)
    orientation = _exif_orientation(data)

    did_resize = False
    try:
        bgr, resized_early = _resize_long_edge(bgr, max_long_edge)
        if resized_early:
            steps.append("resize_long_edge")
            did_resize = True
    except Exception as exc:  # noqa: BLE001
        logger.warning("early resize failed; continuing at decoded size: %s", exc)

    page, crop_step, crop_meta = _extract_page(bgr)
    steps.append(crop_step)

    deskewed, skew_applied = _deskew_bgr(page)
    if abs(skew_applied) >= _MIN_SKEW_APPLY_DEG:
        steps.append("deskew")
    else:
        steps.append("deskew_skipped")

    try:
        balanced = _scanner_whiten(deskewed)
        steps.append("scanner_whiten")
    except Exception as exc:  # noqa: BLE001
        logger.warning("scanner whiten failed; using rectified page: %s", exc)
        balanced = deskewed
        steps.append("scanner_whiten_skipped")

    # Vision models under-attend ink touching the image border; pad the bottom
    # so a last-line fraction denominator never sits at the edge.
    try:
        pad_px = max(24, int(round(balanced.shape[0] * 0.03)))
        balanced = cv2.copyMakeBorder(
            balanced, 0, pad_px, 0, 0, cv2.BORDER_CONSTANT, value=(255, 255, 255)
        )
        steps.append("bottom_pad")
    except Exception as exc:  # noqa: BLE001
        logger.warning("bottom pad failed; continuing without: %s", exc)

    try:
        final, resized_late = _resize_long_edge(balanced, max_long_edge)
        if resized_late:
            if "resize_long_edge" not in steps:
                steps.append("resize_long_edge")
            did_resize = True
    except Exception as exc:  # noqa: BLE001
        logger.warning("resize failed; using full size: %s", exc)
        final = balanced
        if not did_resize:
            steps.append("resize_skipped")

    png_bytes = _encode_png(final)
    h, w = final.shape[:2]
    meta: dict[str, Any] = {
        "width": w,
        "height": h,
        "exifOrientation": orientation,
        "skewDegrees": round(skew_applied, 3),
        "cropped": crop_step != "crop_skipped",
        "cropMode": crop_step,
        "cropBox": crop_meta.get("cropBox"),
        "resized": did_resize,
        "maxLongEdge": max_long_edge,
        "steps": steps,
        "pngBytes": len(png_bytes),
        "outputMode": "color_document",
    }
    logger.info(
        "preprocess ok mode=color_document exif=%s skew=%.2f crop=%s size=%sx%s bytes=%s",
        orientation,
        skew_applied,
        crop_step,
        w,
        h,
        len(png_bytes),
    )
    return PreprocessResult(png_bytes=png_bytes, meta=meta)
