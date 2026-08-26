"""Learn the CBSE right-margin marks column and strip those digits from stems."""

from __future__ import annotations

import re
from typing import Any

from app.azure_layout import LayoutPageResult
from app.segmenter import Segment, SectionInfo, line_max_y, line_min_x, line_min_y

LONE_MARKS_RE = re.compile(r"^\s*([1-6])\s*$")
OPTION_LABEL_RE = re.compile(r"^\s*[\(\[]?\s*[A-Da-d]\s*[\)\].]")
CLUSTER_GAP_IN = 0.3
MIN_CLUSTER_SIZE = 5


def _line_content(line: dict[str, Any]) -> str:
    return str(line.get("content") or "")


def _y_overlap_ratio(a: dict[str, Any], b: dict[str, Any]) -> float:
    a0, a1 = line_min_y(a), line_max_y(a)
    b0, b1 = line_min_y(b), line_max_y(b)
    overlap = max(0.0, min(a1, b1) - max(a0, b0))
    height = max(a1 - a0, b1 - b0, 1e-6)
    return overlap / height


def _cluster_xs(xs: list[float]) -> list[list[float]]:
    if not xs:
        return []
    ordered = sorted(xs)
    clusters: list[list[float]] = [[ordered[0]]]
    for value in ordered[1:]:
        if value - clusters[-1][-1] <= CLUSTER_GAP_IN:
            clusters[-1].append(value)
        else:
            clusters.append([value])
    return clusters


def learn_marks_band(pages: list[LayoutPageResult]) -> tuple[float, float] | None:
    samples: list[tuple[float, float]] = []  # (min_x, page_width)
    for page in pages:
        width = page.width or 0.0
        for line in page.lines or []:
            if not LONE_MARKS_RE.match(_line_content(line)):
                continue
            samples.append((line_min_x(line), width))
    if len(samples) < MIN_CLUSTER_SIZE:
        return None
    xs = [item[0] for item in samples]
    page_width = max((item[1] for item in samples), default=0.0)
    clusters = _cluster_xs(xs)
    eligible = []
    for cluster in clusters:
        center = sum(cluster) / len(cluster)
        if page_width > 0 and center <= 0.75 * page_width:
            continue
        eligible.append(cluster)
    if not eligible:
        return None
    best = max(eligible, key=len)
    if len(best) < MIN_CLUSTER_SIZE:
        return None
    return (min(best) - 0.05, max(best) + 0.05)


def _has_option_label_to_the_left(
    digit_line: dict[str, Any],
    siblings: list[dict[str, Any]],
) -> bool:
    digit_x = line_min_x(digit_line)
    for other in siblings:
        if other is digit_line:
            continue
        if not OPTION_LABEL_RE.match(_line_content(other)):
            continue
        if line_min_x(other) >= digit_x:
            continue
        if _y_overlap_ratio(digit_line, other) >= 0.5:
            return True
    return False


def collect_mark_values(
    segment: Segment,
    band: tuple[float, float] | None,
) -> tuple[list[int], list[dict[str, Any]]]:
    if band is None:
        return [], []
    excluded: list[dict[str, Any]] = []
    values: list[int] = []
    siblings = list(segment.lines)
    for line in segment.lines:
        match = LONE_MARKS_RE.match(_line_content(line))
        if not match:
            continue
        x = line_min_x(line)
        if not (band[0] <= x <= band[1]):
            continue
        if _has_option_label_to_the_left(line, siblings):
            continue
        values.append(int(match.group(1)))
        excluded.append(line)
    return values, excluded


def resolve_question_marks(values: list[int]) -> int | None:
    """Same digit repeated (OR branches) → that value; mixed subpart digits → sum."""
    if not values:
        return None
    unique = set(values)
    if len(unique) == 1:
        return values[0]
    return sum(values)


def extract_marks(
    segment: Segment,
    band: tuple[float, float] | None,
) -> tuple[int | None, list[dict[str, Any]]]:
    values, excluded = collect_mark_values(segment, band)
    return resolve_question_marks(values), excluded


def cross_check_marks(
    marks: int | None,
    sections: list[SectionInfo],
    question_number: int,
) -> list[str]:
    if marks is None or not sections:
        return []
    section = None
    for item in sections:
        if item.question_range is None:
            section = item
            continue
        lo, hi = item.question_range
        if lo <= question_number <= hi:
            section = item
            break
    if section is None or section.marks_per_question is None:
        return []
    if marks != section.marks_per_question:
        return ["Marks mismatch vs section header"]
    return []
