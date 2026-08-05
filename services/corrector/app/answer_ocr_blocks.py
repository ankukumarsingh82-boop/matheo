"""Parse / render [TEXT] and [DIAGRAM] blocks in stem-grounded answer-sheet OCR."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

OcrBlockKind = Literal["text", "diagram", "raw"]

# Optional q= attribution written by the OCR vision model, e.g. [TEXT q=4],
# [DIAGRAM q=4(i)], [TEXT q=?] when the model could not attribute the block.
_OPEN_TAG_RE = re.compile(
    r"\[(TEXT|DIAGRAM)(?:\s+q\s*=\s*(?P<q>[^\]\s]+))?\s*\]",
    re.IGNORECASE,
)


@dataclass
class OcrBlock:
    kind: OcrBlockKind
    body: str
    q: str | None = None


def parse_answer_sheet_ocr_blocks(text: str) -> list[OcrBlock]:
    """Split OCR into ordered TEXT / DIAGRAM / raw segments.

    Gaps between tags become ``raw``. Unclosed open tags take body until the
    next open tag or end of string (fail-soft).
    """
    if not text:
        return []

    blocks: list[OcrBlock] = []
    pos = 0
    while pos < len(text):
        open_match = _OPEN_TAG_RE.search(text, pos)
        if open_match is None:
            remainder = text[pos:]
            if remainder:
                blocks.append(OcrBlock(kind="raw", body=remainder))
            break

        if open_match.start() > pos:
            blocks.append(OcrBlock(kind="raw", body=text[pos : open_match.start()]))

        kind = open_match.group(1).lower()
        assert kind in ("text", "diagram")
        q_raw = open_match.group("q")
        q = q_raw if q_raw and q_raw != "?" else None
        body_start = open_match.end()
        close_re = re.compile(rf"\[/{kind}\]", re.IGNORECASE)
        close_match = close_re.search(text, body_start)
        next_open = _OPEN_TAG_RE.search(text, body_start)

        if close_match and (
            next_open is None or close_match.start() <= next_open.start()
        ):
            blocks.append(
                OcrBlock(kind=kind, body=text[body_start : close_match.start()], q=q)
            )
            pos = close_match.end()
            continue

        # Unclosed: consume until next open tag or EOF.
        end = next_open.start() if next_open else len(text)
        blocks.append(OcrBlock(kind=kind, body=text[body_start:end], q=q))
        pos = end

    if not blocks:
        return [OcrBlock(kind="raw", body=text)]
    return blocks


def render_answer_sheet_ocr_blocks(blocks: list[OcrBlock]) -> str:
    """Reassemble OCR with original tag wrappers (raw segments unchanged)."""
    parts: list[str] = []
    for block in blocks:
        if block.kind == "raw":
            parts.append(block.body)
            continue
        tag = block.kind.upper()
        attr = f" q={block.q}" if block.q else ""
        parts.append(f"[{tag}{attr}]{block.body}[/{tag}]")
    return "".join(parts)


def has_answer_sheet_ocr_tags(text: str) -> bool:
    return bool(_OPEN_TAG_RE.search(text or ""))


def text_bodies_only(text: str) -> str:
    """Concatenate [TEXT] interiors; empty when only DIAGRAM/raw gaps remain."""
    if not has_answer_sheet_ocr_tags(text):
        return text
    bodies = [b.body for b in parse_answer_sheet_ocr_blocks(text) if b.kind == "text"]
    return "\n".join(bodies)


def has_diagram_answer(text: str | None) -> bool:
    """True when OCR contains a non-empty [DIAGRAM] body (valid geometry attempt)."""
    if not text or not has_answer_sheet_ocr_tags(text):
        return False
    return any(
        block.kind == "diagram" and block.body.strip()
        for block in parse_answer_sheet_ocr_blocks(text)
    )
