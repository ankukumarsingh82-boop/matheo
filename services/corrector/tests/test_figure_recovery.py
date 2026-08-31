"""Unit tests for logo filtering and Fig-label recovery helpers."""

from app.azure_layout import LayoutFigure
from app.figure_recovery import (
    is_header_logo_figure,
    normalize_fig_label,
    question_needs_figure,
)
from app.layout_pipeline import bind_figures_to_questions, LinearizedPaper
from app.schemas import ExtractedQuestion


def test_normalize_fig_label_variants():
    assert normalize_fig_label("Fig. 6.3") == "Fig. 6.3"
    assert normalize_fig_label("Fig.6.6") == "Fig. 6.6"
    assert normalize_fig_label("Figure 6.4") == "Fig. 6.4"


def test_header_logo_in_top_band():
    logo = LayoutFigure(
        id="1",
        page=1,
        polygon=[0.4, 0.17, 1.3, 0.17, 1.3, 0.95, 0.4, 0.95],
        confidence=0.65,
        image_bytes=b"png",
    )
    assert is_header_logo_figure(logo, page_width=10.0, page_height=14.0) is True


def test_number_line_figure_not_logo():
    fig = LayoutFigure(
        id="2",
        page=1,
        polygon=[0.5, 6.5, 8.5, 6.5, 8.5, 7.2, 0.5, 7.2],
        confidence=0.8,
        image_bytes=b"png",
        fig_label="Fig. 6.3",
    )
    assert is_header_logo_figure(fig, page_width=10.0, page_height=14.0) is False


def test_midpage_circuit_crop_is_not_logo():
    circuit = LayoutFigure(
        id="3",
        page=1,
        polygon=[1.0, 3.0, 8.0, 3.0, 8.0, 5.5, 1.0, 5.5],
        confidence=0.8,
        image_bytes=b"png",
        caption="circuit with ammeter and key",
        fig_label="Fig. 12.4",
    )
    assert is_header_logo_figure(circuit, page_width=10.0, page_height=14.0) is False
    assert question_needs_figure("Draw the circuit diagram of a series combination")


def test_question_needs_figure():
    assert question_needs_figure("The inequality representing the following graph is")
    assert question_needs_figure("as shown in Fig. 6.3")
    assert not question_needs_figure("If x < 7, then")


def test_bind_ignores_stray_fig_token_when_labels_present():
    crop_a = LayoutFigure(
        id="1",
        page=1,
        confidence=0.82,
        image_bytes=b"a",
        mime_type="image/png",
        fig_label="Fig. 6.4",
    )
    crop_b = LayoutFigure(
        id="2",
        page=1,
        confidence=0.82,
        image_bytes=b"b",
        mime_type="image/png",
        fig_label="Fig. 6.5",
    )
    linearized = LinearizedPaper(
        text="...",
        assets=[],
        figures=[crop_a, crop_b],
        token_to_figure={"FIG_1": crop_a, "FIG_2": crop_b},
    )
    questions = [
        ExtractedQuestion(
            questionNumber="15",
            questionLabel="Q15",
            question="Shaded part in Fig. 6.5 described as [FIG_1] Fig. 6.7",
            confidence=0.9,
        ),
    ]
    bound, _ = bind_figures_to_questions(questions, linearized)
    assert [d.assetId for d in bound[0].diagrams] == ["FIG_2"]
    crop = LayoutFigure(
        id="1",
        page=1,
        polygon=[1, 7, 8, 7, 8, 8, 1, 8],
        confidence=0.82,
        image_bytes=b"fakepng",
        mime_type="image/png",
        fig_label="Fig. 6.4",
    )
    linearized = LinearizedPaper(
        text="...",
        assets=[],
        figures=[crop],
        token_to_figure={"FIG_1": crop},
    )
    questions = [
        ExtractedQuestion(
            questionNumber="1",
            questionLabel="Q1",
            question="If x < 7, then (a) -x < -7",
            confidence=0.9,
        ),
        ExtractedQuestion(
            questionNumber="9",
            questionLabel="Q9",
            question="The linear inequality representing the solution set given in Fig. 6.4 is",
            confidence=0.9,
        ),
        ExtractedQuestion(
            questionNumber="14",
            questionLabel="Q14",
            question="The shaded part of the number line in Fig. 6.4 can also be represented as",
            confidence=0.9,
        ),
    ]
    bound, _ = bind_figures_to_questions(questions, linearized)
    assert bound[0].diagrams == []
    assert len(bound[1].diagrams) == 1
    assert len(bound[2].diagrams) == 1
    assert bound[1].diagrams[0].assetId == "FIG_1"
    assert bound[2].diagrams[0].assetId == "FIG_1"
