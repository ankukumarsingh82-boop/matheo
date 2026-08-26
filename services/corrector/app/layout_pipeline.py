"""Linearize layout output and bind figure crops to extracted questions."""

from __future__ import annotations

import base64
import re
from dataclasses import dataclass, field

from app.azure_layout import LayoutDocumentResult, LayoutFigure, LayoutTable, is_low_confidence
from app.figure_recovery import normalize_fig_label, question_needs_figure
from app.schemas import ExtractedQuestion, PageAsset, QuestionDiagram, QuestionReferenceImage

FIG_TOKEN_RE = re.compile(r"\[FIG_(\d+)\]", re.IGNORECASE)
FIG_LABEL_RE = re.compile(r"Fig(?:ure)?\.?\s*(\d+(?:\.\d+)*)", re.IGNORECASE)
FIG_DISPLAY_STRIP_RE = re.compile(r"\[\s*FIG[_ ]?[\w?]*\s*\]", re.IGNORECASE)


@dataclass
class LinearizedPaper:
    text: str
    assets: list[PageAsset] = field(default_factory=list)
    figures: list[LayoutFigure] = field(default_factory=list)
    token_to_figure: dict[str, LayoutFigure] = field(default_factory=dict)


def _figure_to_asset(token: str, figure: LayoutFigure, index: int) -> PageAsset:
    image_b64 = base64.b64encode(figure.image_bytes).decode("ascii") if figure.image_bytes else None
    return PageAsset(
        id=token,
        type="figure",
        page=figure.page,
        confidence=figure.confidence,
        lowConfidence=is_low_confidence(figure),
        figLabel=figure.fig_label,
        caption=figure.caption,
        mimeType=figure.mime_type,
        imageBase64=image_b64,
        bbox=figure.polygon or None,
    )


def _table_block(markdown: str) -> str:
    return f"\n\n[TABLE]\n{markdown.strip()}\n[/TABLE]\n"


def _guess_table_insert_offset(content: str, markdown: str) -> int | None:
    first = next((line for line in markdown.splitlines() if line.strip()), "")
    cells = [cell.strip() for cell in first.strip().strip("|").split("|") if cell.strip()]
    cells = [cell for cell in cells if not re.fullmatch(r":?-{2,}:?", cell)]
    if len(cells) < 2:
        return None
    needle = cells[0]
    idx = content.find(needle)
    if idx < 0:
        return None
    newline = content.find("\n", idx)
    return newline + 1 if newline >= 0 else idx


def insert_tables_in_reading_order(content: str, tables: list[LayoutTable]) -> str:
    """Place [TABLE] blocks at Azure span offsets instead of dumping them at EOF."""
    pending: list[tuple[int, str]] = []
    leftover: list[str] = []
    for table in tables:
        md = (table.markdown or "").strip()
        if not md or md in content:
            continue
        block = _table_block(md)
        offset = table.span_offset
        if offset is None or offset < 0 or offset > len(content):
            guessed = _guess_table_insert_offset(content, md)
            if guessed is None:
                leftover.append(block)
                continue
            offset = guessed
        pending.append((offset, block))
    pending.sort(key=lambda item: item[0])
    out: list[str] = []
    last = 0
    for offset, block in pending:
        cut = min(max(offset, last), len(content))
        out.append(content[last:cut])
        out.append(block)
        last = cut
    out.append(content[last:])
    body = "".join(out)
    if leftover:
        body = body.rstrip() + "".join(leftover)
    return body.strip()


def linearize_layout_document(layout: LayoutDocumentResult) -> LinearizedPaper:
    """
    Build extraction text:
    - DI content as base
    - Insert table markdown in reading order (not at end of paper)
    - Assign [FIG_n] tokens in reading order next to Fig. labels when possible
    """
    content = (layout.content or "").strip()
    figures = [f for f in layout.figures if f.image_bytes]
    if not figures:
        figures = list(layout.figures)

    token_to_figure: dict[str, LayoutFigure] = {}
    assets: list[PageAsset] = []
    for index, figure in enumerate(figures, start=1):
        token = f"FIG_{index}"
        token_to_figure[token] = figure
        assets.append(_figure_to_asset(token, figure, index))

    body = insert_tables_in_reading_order(content, list(layout.tables))
    for index, figure in enumerate(figures, start=1):
        token = f"[FIG_{index}]"
        label = normalize_fig_label(figure.fig_label) or normalize_fig_label(figure.caption)
        caption = (figure.caption or "").strip()
        replaced = False
        if label:
            # Match "Fig. 6.3" / "Fig.6.3" / "Figure 6.3"
            pattern = re.compile(
                rf"Fig(?:ure)?\.?\s*{re.escape(label.split(' ', 1)[-1])}",
                re.IGNORECASE,
            )
            if pattern.search(body) and token not in body:
                body = pattern.sub(lambda m: f"{m.group(0)} {token}", body, count=1)
                replaced = True
        if not replaced and caption and caption in body and token not in body:
            body = body.replace(caption, f"{caption}\n{token}", 1)
            replaced = True
        if not replaced:
            pass

    missing = [f"[FIG_{i}]" for i in range(1, len(figures) + 1) if f"[FIG_{i}]" not in body]
    if missing:
        body = (body + "\n\n" + "\n".join(missing)).strip()

    return LinearizedPaper(
        text=body,
        assets=assets,
        figures=figures,
        token_to_figure=token_to_figure,
    )


def _tokens_in_text(text: str) -> list[str]:
    return [f"FIG_{m.group(1)}" for m in FIG_TOKEN_RE.finditer(text or "")]


def _labels_in_text(text: str) -> list[str]:
    return [
        label
        for label in (normalize_fig_label(m.group(0)) for m in FIG_LABEL_RE.finditer(text or ""))
        if label
    ]


def _attach_figure(
    question: ExtractedQuestion,
    token: str,
    figure: LayoutFigure,
    *,
    note: str | None = None,
) -> None:
    if not figure.image_bytes:
        return
    # Avoid duplicate attach of same asset on one question.
    if token in (question.boundAssetIds or []):
        return
    b64 = base64.b64encode(figure.image_bytes).decode("ascii")
    label = normalize_fig_label(figure.fig_label) or figure.fig_label or token
    question.referenceImages.append(
        QuestionReferenceImage(
            mimeType=figure.mime_type,
            dataBase64=b64,
            label=label,
        )
    )
    question.diagrams.append(
        QuestionDiagram(
            label=label,
            diagramText="",
            diagramSvg=None,
            diagramImageUrl=None,
            diagramVerifyStatus="skipped",
            assetId=token,
            lowConfidence=is_low_confidence(figure),
            imageBase64=b64,
            mimeType=figure.mime_type,
        )
    )
    question.diagramImageUrls.append(f"asset:{token}")
    question.boundAssetIds.append(token)
    if note:
        question.validationIssues = [*question.validationIssues, note]
    if is_low_confidence(figure):
        question.validationIssues = [
            *question.validationIssues,
            "Low-confidence figure crop — review attachment",
        ]


def bind_figures_to_questions(
    questions: list[ExtractedQuestion],
    linearized: LinearizedPaper,
) -> tuple[list[ExtractedQuestion], list[PageAsset]]:
    """
    Attach crops to questions via [FIG_n] tokens and Fig. labels.
    Label matches may share the same crop across questions.
    Proximity only for leftover assets onto questions that clearly need a figure.
    """
    token_to_figure = linearized.token_to_figure
    label_to_tokens: dict[str, list[str]] = {}
    for token, figure in token_to_figure.items():
        label = normalize_fig_label(figure.fig_label) or normalize_fig_label(figure.caption)
        if not label:
            continue
        label_to_tokens.setdefault(label.lower(), []).append(token)

    label_bound_tokens: set[str] = set()

    for question in questions:
        question.referenceImages = []
        question.diagrams = []
        question.diagramImageUrls = []
        question.boundAssetIds = []
        question.needsDiagram = False
        question.diagramText = None

        blob = f"{question.passage or ''}\n{question.question or ''}"
        tokens = _tokens_in_text(blob)
        labels = _labels_in_text(blob)

        ordered_tokens: list[str] = []
        seen: set[str] = set()

        def _push(token: str) -> None:
            key = token.upper()
            if not key.startswith("FIG_"):
                key = token
            if key in seen:
                return
            seen.add(key)
            ordered_tokens.append(key)

        for token in tokens:
            _push(token)

        for label in labels:
            for token in label_to_tokens.get(label.lower(), []):
                _push(token)

        label_set = {label.lower() for label in labels}
        needs_visual = question_needs_figure(blob)

        if label_set:
            # Prefer crops whose Fig. label matches citations in the stem.
            filtered = []
            for token in ordered_tokens:
                figure = token_to_figure.get(token)
                if not figure:
                    continue
                fig_label = normalize_fig_label(figure.fig_label) or normalize_fig_label(
                    figure.caption
                )
                if fig_label and fig_label.lower() not in label_set:
                    continue
                filtered.append(token)
            ordered_tokens = filtered
        elif ordered_tokens and not needs_visual:
            # Stray [FIG_n] injected into a plain MCQ — ignore.
            ordered_tokens = []

        for token in ordered_tokens:
            figure = token_to_figure.get(token)
            if not figure:
                continue
            _attach_figure(question, token, figure)
            label_bound_tokens.add(token)

    # "Following graph" with no Fig. citation: bind the next Fig. label that
    # appears after this stem in the linearized paper text (share OK).
    paper_text = linearized.text or ""
    for question in questions:
        if question.diagrams:
            continue
        blob = f"{question.passage or ''}\n{question.question or ''}"
        if not re.search(r"\bfollowing graph\b|\bfollowing figure\b", blob, re.I):
            continue
        # Locate a stable snippet of the stem inside the paper text.
        anchor = re.sub(r"\s+", " ", (question.question or "")[:80]).strip()
        pos = paper_text.lower().find(anchor[:40].lower()) if anchor else -1
        search_from = max(0, pos) if pos >= 0 else 0
        tail = paper_text[search_from:]
        match = FIG_LABEL_RE.search(tail)
        if not match:
            continue
        label = normalize_fig_label(match.group(0))
        if not label:
            continue
        for token in label_to_tokens.get(label.lower(), []):
            figure = token_to_figure.get(token)
            if not figure:
                continue
            _attach_figure(
                question,
                token,
                figure,
                note="Figure auto-attached for 'following graph' — confirm in review",
            )
            label_bound_tokens.add(token)
            break

    # Proximity fallback: only onto questions that need a visual.
    # Prefer earlier (reading-order) unused figures — usually the matching graph.
    unused = [t for t in token_to_figure if t not in label_bound_tokens]
    needy = [
        q
        for q in questions
        if not q.diagrams
        and question_needs_figure(f"{q.passage or ''}\n{q.question or ''}")
    ]
    for token, question in zip(unused, needy):
        figure = token_to_figure[token]
        # Skip unlabeled/low-signal leftovers that look like letterheads.
        if not figure.fig_label and figure.confidence < 0.7:
            continue
        _attach_figure(
            question,
            token,
            figure,
            note="Figure auto-attached by proximity — confirm in review",
        )

    return questions, linearized.assets


def strip_fig_tokens_for_display(text: str) -> str:
    """Remove machine [FIG_n] tokens from student-facing text."""
    cleaned = FIG_DISPLAY_STRIP_RE.sub("", text or "")
    cleaned = re.sub(r"[ \t]{2,}", " ", cleaned)
    cleaned = re.sub(r"[ \t]+\n", "\n", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()
