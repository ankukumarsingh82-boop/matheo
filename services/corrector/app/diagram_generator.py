"""Generate SVG diagrams from [DIAGRAM] text and verify against source page images."""

from __future__ import annotations

import asyncio
import base64
import logging
import os
import re
from dataclasses import dataclass
from typing import Optional, Sequence

import httpx
from pydantic import BaseModel, Field

from app.llm import get_ocr_config, structured
from app.prompts import DIAGRAM_SVG_PROMPT, DIAGRAM_VERIFY_PROMPT
from app.schemas import ExtractedQuestion, QuestionDiagram, UploadFileMeta
from app.utils import (
    format_prompt_template,
    parent_question_number,
    split_ocr_top_level_questions,
)

logger = logging.getLogger(__name__)

DIAGRAM_BLOCK_RE = re.compile(
    r"\[DIAGRAM\](.*?)\[/DIAGRAM\]",
    re.IGNORECASE | re.DOTALL,
)
SUBPART_LABEL_RE = re.compile(
    r"(?m)^[\(\[]?\s*(?P<label>(?:i{1,3}|iv|v|vi{0,3}|ix|x|[a-e]))\s*[\)\]]?\s*$",
    re.IGNORECASE,
)
SUBPART_INLINE_RE = re.compile(
    r"[\(\[](?P<label>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])[\)\]]",
    re.IGNORECASE,
)
GEOMETRY_HINT_RE = re.compile(
    r"\b(rectangle|triangle|circle|quadrilateral|parallelogram|rhombus|square|"
    r"diagonal|vertices?|intersect|angle|tick\s*marks?|labelled|labeled)\b",
    re.IGNORECASE,
)
SUBPART_MARKER_RE = re.compile(
    r"(?:\\\[[\s\n]*)?(?:\\text\{\s*)?Sub-part\s+label:\s*(?:\}\s*)?"
    r"[\(\[]?(?P<label>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])[\)\]]?"
    r"(?:\s*\})?(?:[\s\n]*\\\])?",
    re.IGNORECASE,
)
DISPLAY_MATH_RE = re.compile(r"\\\[|\\\]")
NEXT_NUMBERED_Q_RE = re.compile(r"(?m)^\d+\.\s+")
MAX_DIAGRAM_RETRIES = max(1, int(os.getenv("DIAGRAM_GEN_MAX_RETRIES", "2")))
# Default OFF: teachers attach diagram photos/files in the editor instead of
# waiting on AI SVG generation during worksheet upload extract.
DIAGRAM_GEN_ENABLED = os.getenv("WORKSHEET_GENERATE_DIAGRAMS", "0").strip().lower() not in (
    "0",
    "false",
    "no",
    "off",
)


class DiagramSvgResult(BaseModel):
    svg: str = Field(min_length=1)


class DiagramVerifyResult(BaseModel):
    matches: bool
    reason: str = ""


@dataclass
class DiagramPart:
    label: Optional[str]
    body: str


def extract_diagram_blocks(text: str) -> list[str]:
    if not text:
        return []
    return [match.group(1).strip() for match in DIAGRAM_BLOCK_RE.finditer(text) if match.group(1).strip()]


def strip_diagram_blocks(text: str) -> str:
    if not text:
        return text
    cleaned = DIAGRAM_BLOCK_RE.sub("", text)
    return re.sub(r"\n{3,}", "\n\n", cleaned).strip()


def combine_diagram_text(blocks: list[str]) -> Optional[str]:
    if not blocks:
        return None
    if len(blocks) == 1:
        return f"[DIAGRAM]\n{blocks[0]}\n[/DIAGRAM]"
    parts = [f"[DIAGRAM]\n{block}\n[/DIAGRAM]" for block in blocks]
    return "\n\n".join(parts)


def _format_subpart_label(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    token = raw.strip().lower()
    return f"({token})"


def _looks_like_geometry(text: str) -> bool:
    return bool(text.strip()) and bool(GEOMETRY_HINT_RE.search(text))


def wrap_unlabeled_figure_prose(ocr_slice: str) -> str:
    """Wrap geometry prose under (i)/(ii) labels that OCR left untagged."""
    if not ocr_slice or not ocr_slice.strip():
        return ocr_slice

    # Protect existing diagram blocks so we don't double-wrap.
    placeholders: list[str] = []

    def _stash(match: re.Match[str]) -> str:
        placeholders.append(match.group(0))
        return f"__DIAGRAM_PLACEHOLDER_{len(placeholders) - 1}__"

    working = DIAGRAM_BLOCK_RE.sub(_stash, ocr_slice)
    lines = working.splitlines()
    out: list[str] = []
    index = 0
    while index < len(lines):
        line = lines[index]
        label_match = SUBPART_LABEL_RE.match(line.strip())
        if not label_match:
            out.append(line)
            index += 1
            continue

        label = _format_subpart_label(label_match.group("label"))
        out.append(line)
        index += 1
        # Skip blank lines after label
        while index < len(lines) and not lines[index].strip():
            out.append(lines[index])
            index += 1
        if index >= len(lines):
            break
        if "__DIAGRAM_PLACEHOLDER_" in lines[index]:
            continue
        if DIAGRAM_BLOCK_RE.search(lines[index]):
            continue

        # Collect consecutive geometry lines until next sub-part / numbered Q / blank+non-geo
        chunk: list[str] = []
        while index < len(lines):
            candidate = lines[index]
            stripped = candidate.strip()
            if not stripped:
                # Allow a single blank inside a figure; stop on double blank
                if chunk and index + 1 < len(lines) and not lines[index + 1].strip():
                    break
                if chunk:
                    chunk.append(candidate)
                    index += 1
                    continue
                break
            if SUBPART_LABEL_RE.match(stripped) or NEXT_NUMBERED_Q_RE.match(stripped):
                break
            if "__DIAGRAM_PLACEHOLDER_" in candidate:
                break
            chunk.append(candidate)
            index += 1

        body = "\n".join(chunk).strip()
        if body and _looks_like_geometry(body):
            if label and "Sub-part label:" not in body:
                body = f"{body}\nSub-part label: {label}"
            out.append("[DIAGRAM]")
            out.append(body)
            out.append("[/DIAGRAM]")
        else:
            out.extend(chunk)

    restored = "\n".join(out)
    for i, block in enumerate(placeholders):
        restored = restored.replace(f"__DIAGRAM_PLACEHOLDER_{i}__", block)
    return restored


def _strip_latex_wrappers(text: str) -> str:
    """Flatten \\[ \\text{...} \\] style OCR into readable prose."""
    if not text:
        return text
    cleaned = text
    cleaned = re.sub(r"\\text\{([^{}]*)\}", r"\1", cleaned)
    cleaned = re.sub(r"\\\(|\\\)|\\\[|\\\]", "", cleaned)
    cleaned = cleaned.replace("^\\circ", "°").replace("^circ", "°")
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned.strip()


def collect_diagram_parts_from_subpart_markers(text: str) -> list[DiagramPart]:
    """Parse OCR that describes figures then ends each with 'Sub-part label: (i)'."""
    if not text or not SUBPART_MARKER_RE.search(text):
        return []

    parts: list[DiagramPart] = []
    matches = list(SUBPART_MARKER_RE.finditer(text))
    for index, match in enumerate(matches):
        start = matches[index - 1].end() if index > 0 else 0
        chunk = text[start : match.start()].strip()
        # Drop leading stem / question number lines that are not geometry
        lines = [line.strip() for line in chunk.splitlines() if line.strip()]
        geo_lines: list[str] = []
        for line in lines:
            plain = _strip_latex_wrappers(line)
            if not plain:
                continue
            if re.match(r"^\d+\.", plain):
                continue
            if plain.lower().startswith("find all the other"):
                continue
            if _looks_like_geometry(plain) or plain.lower().startswith("vertices"):
                geo_lines.append(plain)
            elif geo_lines:
                geo_lines.append(plain)
        body = "\n".join(geo_lines).strip()
        if not body or not _looks_like_geometry(body):
            continue
        label = _format_subpart_label(match.group("label"))
        if label and "Sub-part label:" not in body:
            body = f"{body}\nSub-part label: {label}"
        parts.append(DiagramPart(label=label, body=body))
    return parts


def _assign_missing_labels(parts: list[DiagramPart], source_text: str) -> list[DiagramPart]:
    """Fill missing (i)/(ii) labels from order of sub-part markers in the source."""
    if not parts:
        return parts
    labels_in_source = [
        _format_subpart_label(m.group("label"))
        for m in SUBPART_MARKER_RE.finditer(source_text)
    ]
    if not labels_in_source:
        labels_in_source = [
            _format_subpart_label(m.group("label"))
            for m in SUBPART_INLINE_RE.finditer(source_text)
        ]
        # Prefer standalone labels like lines that are only (i)
        standalone = [
            _format_subpart_label(m.group("label"))
            for m in SUBPART_LABEL_RE.finditer(source_text)
        ]
        if len(standalone) >= len(parts):
            labels_in_source = standalone
    if len(labels_in_source) < len(parts):
        return parts
    updated: list[DiagramPart] = []
    for index, part in enumerate(parts):
        label = part.label or labels_in_source[index]
        body = part.body
        if label and "Sub-part label:" not in body:
            body = f"{body}\nSub-part label: {label}"
        updated.append(DiagramPart(label=label, body=body))
    return updated


def _bodies_overlap(a: str, b: str) -> bool:
    left = re.sub(r"\s+", " ", a.lower())
    right = re.sub(r"\s+", " ", b.lower())
    if not left or not right:
        return False
    # Same figure if a distinctive token (shape+vertices) appears in both
    for token in ("rectangle abcd", "rectangle pqrs", "triangle", "circle"):
        if token in left and token in right:
            return True
    shorter, longer = (left, right) if len(left) <= len(right) else (right, left)
    return len(shorter) > 40 and shorter[:60] in longer


def _merge_diagram_parts(*groups: list[DiagramPart]) -> list[DiagramPart]:
    """Merge parts from tagged blocks and marker scans; prefer labeled + longer body."""
    by_label: dict[str, DiagramPart] = {}
    unlabeled: list[DiagramPart] = []
    for group in groups:
        for part in group:
            if part.label:
                existing = by_label.get(part.label)
                if existing is None or len(part.body) > len(existing.body):
                    by_label[part.label] = part
            else:
                unlabeled.append(part)

    merged: list[DiagramPart] = list(by_label.values())
    for part in unlabeled:
        if any(_bodies_overlap(part.body, existing.body) for existing in merged):
            continue
        merged.append(part)

    label_order = {"(i)": 0, "(ii)": 1, "(iii)": 2, "(iv)": 3, "(v)": 4, "(a)": 0, "(b)": 1}

    def sort_key(part: DiagramPart) -> tuple[int, str]:
        return (label_order.get((part.label or "").lower(), 100), part.label or "")

    return sorted(merged, key=sort_key)


def collect_diagram_parts_from_text(text: str) -> list[DiagramPart]:
    """Extract labeled diagram parts from text that may include [DIAGRAM] blocks."""
    if not text:
        return []
    normalized = wrap_unlabeled_figure_prose(text)
    tagged: list[DiagramPart] = []
    for match in DIAGRAM_BLOCK_RE.finditer(normalized):
        body = match.group(1).strip()
        if not body:
            continue
        label = None
        label_in_body = re.search(
            r"Sub-part label:\s*[\(\[]?(?P<label>i{1,3}|iv|v|vi{0,3}|ix|x|[a-e])[\)\]]?",
            body,
            re.IGNORECASE,
        )
        if label_in_body:
            label = _format_subpart_label(label_in_body.group("label"))
        else:
            prefix = normalized[: match.start()]
            prior = list(SUBPART_INLINE_RE.finditer(prefix))
            if prior:
                label = _format_subpart_label(prior[-1].group("label"))
        tagged.append(DiagramPart(label=label, body=body))

    # Always also scan Sub-part label tails (e.g. PQRS after a tagged (i) figure).
    from_markers = collect_diagram_parts_from_subpart_markers(text)
    # And wrap any remaining unlabeled geometry after stripping tagged blocks.
    remainder = DIAGRAM_BLOCK_RE.sub("", normalized)
    remainder_wrapped = wrap_unlabeled_figure_prose(remainder)
    from_remainder: list[DiagramPart] = []
    for match in DIAGRAM_BLOCK_RE.finditer(remainder_wrapped):
        body = match.group(1).strip()
        if body and _looks_like_geometry(body):
            from_remainder.append(DiagramPart(label=None, body=body))
    if not from_remainder:
        # Change3 style: geometry then "Sub-part label: (ii)" with no opening (ii) line
        from_remainder = collect_diagram_parts_from_subpart_markers(remainder)

    merged = _merge_diagram_parts(tagged, from_markers, from_remainder)
    return _assign_missing_labels(merged, text)


def ocr_slice_for_question(ocr_text: str, question_number: str) -> str:
    parent = parent_question_number(question_number)
    for number, body in split_ocr_top_level_questions(ocr_text):
        if number == parent:
            return body
    return ""


def strip_geometry_prose_after_subparts(text: str) -> str:
    """Remove unlabeled geometry dumps / latex figure prose from the stem."""
    if not text:
        return text
    cleaned = SUBPART_MARKER_RE.sub("", text)
    cleaned = strip_diagram_blocks(cleaned)
    lines = cleaned.splitlines()
    out: list[str] = []
    index = 0
    while index < len(lines):
        line = lines[index]
        plain = _strip_latex_wrappers(line)
        # Drop standalone geometry description blocks (Change3 leftover PQRS prose).
        if plain and (
            re.match(
                r"^(rectangle|triangle|circle|quadrilateral|parallelogram|rhombus|square)\b",
                plain,
                re.IGNORECASE,
            )
            or plain.lower().startswith("vertices:")
            or plain.lower().startswith("tick marks")
            or plain.lower().startswith("diagonal ")
            or plain.lower().startswith("angle at")
            or (
                (line.strip().startswith(r"\[") or "\\text{Rectangle" in line)
                and _looks_like_geometry(plain)
            )
        ):
            index += 1
            while index < len(lines):
                nxt = lines[index]
                nxt_plain = _strip_latex_wrappers(nxt)
                if not nxt.strip():
                    index += 1
                    break
                if SUBPART_LABEL_RE.match(nxt.strip()) or NEXT_NUMBERED_Q_RE.match(nxt.strip()):
                    break
                if (
                    nxt.strip().startswith(r"\[")
                    or _looks_like_geometry(nxt_plain)
                    or nxt_plain.lower().startswith("vertices")
                    or nxt_plain.lower().startswith("tick marks")
                    or nxt_plain.lower().startswith("diagonal ")
                    or nxt_plain.lower().startswith("angle at")
                    or "sub-part label" in nxt_plain.lower()
                ):
                    index += 1
                    continue
                break
            continue

        label_match = SUBPART_LABEL_RE.match(line.strip())
        out.append(line)
        index += 1
        if not label_match:
            continue
        while index < len(lines) and not lines[index].strip():
            out.append(lines[index])
            index += 1
        while index < len(lines):
            stripped = lines[index].strip()
            if not stripped:
                index += 1
                break
            if SUBPART_LABEL_RE.match(stripped) or NEXT_NUMBERED_Q_RE.match(stripped):
                break
            plain_line = _strip_latex_wrappers(stripped)
            if _looks_like_geometry(plain_line) or plain_line.lower().startswith("vertices:"):
                index += 1
                continue
            break
    cleaned = "\n".join(out)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned).strip()
    cleaned = re.sub(r"(?:\\\[\s*\\\])+", "", cleaned)
    return cleaned.strip()


def rehydrate_diagram_parts(
    item: ExtractedQuestion,
    ocr_text: str,
) -> list[DiagramPart]:
    """Prefer OCR-slice diagrams; fall back to extract text."""
    number = item.originalQuestionNumber or item.questionNumber
    ocr_slice = ocr_slice_for_question(ocr_text, number) if ocr_text else ""
    parts = collect_diagram_parts_from_text(ocr_slice) if ocr_slice else []
    if not parts:
        combined = f"{item.passage or ''}\n{item.question or ''}"
        parts = collect_diagram_parts_from_text(combined)
    return parts


def attach_diagram_parts_to_question(
    item: ExtractedQuestion,
    parts: list[DiagramPart],
) -> ExtractedQuestion:
    item.question = strip_geometry_prose_after_subparts(strip_diagram_blocks(item.question or ""))
    if item.passage:
        item.passage = strip_geometry_prose_after_subparts(
            strip_diagram_blocks(item.passage)
        ) or None

    if not parts:
        item.diagrams = []
        item.diagramText = None
        item.diagramSvg = None
        item.needsDiagram = False
        item.diagramVerifyStatus = "skipped"
        return item

    item.diagrams = [
        QuestionDiagram(
            label=part.label,
            diagramText=f"[DIAGRAM]\n{part.body}\n[/DIAGRAM]",
            diagramSvg=None,
            diagramVerifyStatus="skipped",
        )
        for part in parts
    ]
    item.diagramText = "\n\n".join(d.diagramText for d in item.diagrams)
    item.diagramSvg = None
    item.needsDiagram = True
    item.diagramVerifyStatus = "skipped"
    return item


_SVG_SHAPE_RE = re.compile(
    r"<(?:line|path|polygon|polyline|circle|ellipse|rect|text)\b",
    re.IGNORECASE,
)


def _normalize_svg(svg: str) -> str:
    text = svg.strip().replace("\x00", "")
    fence = re.search(r"```(?:svg)?\s*([\s\S]*?)```", text)
    if fence:
        text = fence.group(1).strip()
    if "<svg" not in text.lower():
        raise ValueError("LLM did not return an SVG element")
    if not text.lower().startswith("<svg"):
        start = text.lower().find("<svg")
        text = text[start:]
    if "xmlns=" not in text:
        text = text.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"', 1)
    return text


def _svg_has_drawable_shapes(svg: str) -> bool:
    return bool(_SVG_SHAPE_RE.search(svg))


def _png_is_nearly_blank(png_bytes: bytes, *, threshold: float = 0.985) -> bool:
    """True if raster is almost entirely one color (blank/black/white)."""
    try:
        from io import BytesIO

        from PIL import Image  # type: ignore
    except Exception:
        return False
    try:
        image = Image.open(BytesIO(png_bytes)).convert("L")
        pixels = list(image.getdata())
        if not pixels:
            return True
        # Count near-white and near-black; blank canvases cluster at extremes.
        near_white = sum(1 for p in pixels if p >= 245)
        near_black = sum(1 for p in pixels if p <= 10)
        dominant = max(near_white, near_black) / len(pixels)
        return dominant >= threshold
    except Exception as exc:
        logger.warning("PNG blankness check failed: %s", exc)
        return False


def _reject_blank_svg(svg: str, png_bytes: Optional[bytes]) -> None:
    """Raise if the candidate SVG has no shapes or rasterizes to a blank image."""
    if not _svg_has_drawable_shapes(svg):
        raise ValueError("SVG has no drawable shape elements")
    if png_bytes is not None and _png_is_nearly_blank(png_bytes):
        raise ValueError("candidate image is blank/black")


def rasterize_svg_to_png(svg: str) -> Optional[bytes]:
    try:
        import cairosvg  # type: ignore
    except Exception:
        logger.warning("cairosvg unavailable; diagram verify will use SVG markup only")
        return None
    try:
        return cairosvg.svg2png(bytestring=svg.encode("utf-8"), output_width=800)
    except Exception as exc:
        logger.warning("SVG rasterize failed: %s", exc)
        return None


async def generate_diagram_svg(diagram_text: str) -> str:
    prompt = format_prompt_template(DIAGRAM_SVG_PROMPT, diagram_text=diagram_text)
    result = await structured(prompt, DiagramSvgResult)
    return _normalize_svg(result.svg)


async def _vision_verify(
    *,
    diagram_text: str,
    source_files: Sequence[UploadFileMeta],
    svg: str,
    png_bytes: Optional[bytes],
) -> DiagramVerifyResult:
    config = get_ocr_config()
    prompt = format_prompt_template(DIAGRAM_VERIFY_PROMPT, diagram_text=diagram_text)
    content: list[dict] = [{"type": "input_text", "text": prompt}]

    for file in source_files[:3]:
        mime = file.content_type or "image/jpeg"
        if mime == "application/pdf":
            continue
        b64 = base64.b64encode(file.data).decode("ascii")
        content.append(
            {
                "type": "input_image",
                "image_url": f"data:{mime};base64,{b64}",
            }
        )

    if png_bytes:
        content.append(
            {
                "type": "input_image",
                "image_url": f"data:image/png;base64,{base64.b64encode(png_bytes).decode('ascii')}",
            }
        )
    else:
        content.append(
            {
                "type": "input_text",
                "text": f"CANDIDATE SVG MARKUP:\n{svg[:8000]}",
            }
        )

    url = (
        f"{config['endpoint']}/openai/v1/responses"
        f"?api-version={config['api_version']}"
    )
    payload = {
        "model": config["deployment"],
        "input": [{"role": "user", "content": content}],
        "text": {"format": {"type": "json_object"}},
    }
    headers = {
        "api-key": str(config["api_key"]),
        "Content-Type": "application/json",
    }
    timeout = httpx.Timeout(float(config["timeout_ms"]) / 1000.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        response = await client.post(url, headers=headers, json=payload)
        response.raise_for_status()
        data = response.json()

    text = data.get("output_text")
    if not text:
        parts: list[str] = []
        for item in data.get("output") or []:
            for part in item.get("content") or []:
                if part.get("type") in ("output_text", "text") and part.get("text"):
                    parts.append(part["text"])
        text = "\n".join(parts)
    if not text:
        raise RuntimeError("Empty diagram verify response")

    import json

    parsed = json.loads(text) if isinstance(text, str) else text
    return DiagramVerifyResult.model_validate(parsed)


async def generate_and_verify_diagram(
    diagram_text: str,
    source_files: Sequence[UploadFileMeta],
) -> tuple[Optional[str], str]:
    """Returns (svg_or_none, verify_status).

    Blank/empty SVGs are rejected and retried. On final failure, prefer
    keeping diagramText without a blank diagramSvg.
    """
    last_good_svg: Optional[str] = None
    for attempt in range(MAX_DIAGRAM_RETRIES + 1):
        try:
            svg = await generate_diagram_svg(diagram_text)
            png = rasterize_svg_to_png(svg)
            _reject_blank_svg(svg, png)
            last_good_svg = svg
            if not source_files:
                return svg, "skipped"
            verify = await _vision_verify(
                diagram_text=diagram_text,
                source_files=source_files,
                svg=svg,
                png_bytes=png,
            )
            if verify.matches:
                return svg, "matched"
            logger.info(
                "Diagram verify mismatch (attempt %s): %s",
                attempt + 1,
                verify.reason,
            )
        except Exception as exc:
            logger.warning("Diagram generate/verify attempt %s failed: %s", attempt + 1, exc)
            await asyncio.sleep(0.5 * (attempt + 1))
    # Prefer text fallback over persisting a blank/failed visual
    return last_good_svg, "failed"


def attach_diagram_text_from_question(item: ExtractedQuestion) -> ExtractedQuestion:
    """Backward-compatible helper used by unit tests."""
    parts = collect_diagram_parts_from_text(
        f"{item.passage or ''}\n{item.question or ''}"
    )
    return attach_diagram_parts_to_question(item, parts)


async def enrich_questions_with_diagrams(
    questions: list[ExtractedQuestion],
    source_files: Sequence[UploadFileMeta],
    ocr_text: str = "",
) -> list[ExtractedQuestion]:
    enriched: list[ExtractedQuestion] = []
    for item in questions:
        parts = rehydrate_diagram_parts(item, ocr_text)
        attach_diagram_parts_to_question(item, parts)

        if not item.diagrams:
            item.needsDiagram = False
            item.diagramVerifyStatus = "skipped"
            enriched.append(item)
            continue

        item.needsDiagram = True
        if not DIAGRAM_GEN_ENABLED:
            item.diagramVerifyStatus = "skipped"
            enriched.append(item)
            continue

        statuses: list[str] = []
        for diagram in item.diagrams:
            svg, status = await generate_and_verify_diagram(
                diagram.diagramText,
                source_files,
            )
            diagram.diagramSvg = svg
            diagram.diagramVerifyStatus = status  # type: ignore[assignment]
            statuses.append(status)
            if status == "failed":
                item.validationIssues = [
                    *item.validationIssues,
                    f"Generated diagram {diagram.label or ''} did not match source — review".strip(),
                ]

        # Convenience fields: first SVG + joined text + aggregate status
        item.diagramText = "\n\n".join(d.diagramText for d in item.diagrams)
        item.diagramSvg = next((d.diagramSvg for d in item.diagrams if d.diagramSvg), None)
        if all(s == "matched" for s in statuses):
            item.diagramVerifyStatus = "matched"
        elif any(s == "failed" for s in statuses):
            item.diagramVerifyStatus = "failed"
        else:
            item.diagramVerifyStatus = "skipped"
        enriched.append(item)
    return enriched
