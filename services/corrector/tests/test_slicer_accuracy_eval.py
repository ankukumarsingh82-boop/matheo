"""Slicer ownership-accuracy eval on labeled real-OCR cases.

Each case is a cleaned OCR text (captured from real pipeline dumps or the new
q-attributed OCR contract) plus ground truth: for every attributable question,
content markers that must land in that question's slice and nowhere else.

Metric: ownership accuracy = correctly attributed keys / attributable keys.
A key is correct only when all its markers are in its own slice and none of
them leaked into another question's slice. Keys whose content carries no
text-layer signal (no header, no tag, no distinctive stem match) are excluded
from the denominator and documented per case.

The aggregate must stay >= 0.9 — this is the regression gate for the slicer.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from app.answer_slicer import slice_answer_sheet
from app.schemas import ExtractedQuestion


def _mk_questions(stems: dict[str, str]) -> list[ExtractedQuestion]:
    return [
        ExtractedQuestion(
            questionNumber=number,
            questionLabel=f"Q{number}",
            question=stem,
            confidence=1.0,
        )
        for number, stem in stems.items()
    ]


# Real stems from the s3 paper (same as scripts/timed_pipeline_dump.py).
S3_STEMS = {
    "1": (
        "Which sequence do you get when you start to add the Counting numbers "
        "up? Can you give a smaller pictorial explanation? (1)"
    ),
    "2": (
        "Can you think of pictorial ways to visualise the sequence of Powers "
        "of 2? Powers of 3? (1)"
    ),
    "3": (
        "What happens when you multiply the triangular numbers by 6 and add 1? "
        "Which sequence do you get? Can you explain it with a picture? (1)"
    ),
    "4": (
        "Name the line segments in Figure. Which of the five marked points are "
        "on exactly one of the line segments? Which are on two of the line "
        "segments? (1) [FIG_1]\n\n"
        "The figure shows one broken polyline made of four connected line "
        "segments with five labeled points L, M, P, Q, and R."
    ),
    "5": (
        "How can you find the degree measure of the angle given below using a "
        "protractor? (1)\n\n"
        "The figure shows two straight rays meeting at a single vertex with a "
        "large circular angle arc indicating the angle to be measured."
    ),
    "6": "Draw a line PQ and take a point which does not lie on this line. (1)",
    "7": (
        "Where are the angles? Angles in a clock: (2)\n\n"
        "The figure shows two analog clock faces with hour hands and minute "
        "hands meeting at the center."
    ),
    "8": "Draw angles with the following degree measures: a) 140\u00b0 b)95\u00b0",
}


# Cleaned OCR captured from the first s3p1/s3p2 dump (Ans5 present,
# polyline emitted after Ans4's text).
S3_RUN1_CLEANED = """[TEXT]
Ans1: 1+1=2 , 1+2=3 , 1+3=4 , 1+4=5 , 1+5=6
[/TEXT]
Powers of 2
Powers of 3
Ans2.
2^1 = 2
2^2 = 4
2^3 = 6
2^4 = 8
2^5 = 10
3^1 = 3
3^2 = 6
3^3 = 9
3^4 = 12
3^5 = 15
Ans3: multiply the triangular
Triangular number multiply of 6 add 1
4 6x1 = 6 6+1 = 7
3 6x3 = 18 18+1 = 19
6 6x6 = 36 36+1 = 37
10 6x10 = 60 60+1 = 61
15 6x15 = 90 90+1 = 91
Ans4.
line segments
LM, MP, PQ, QR
Point P & R
[DIAGRAM]
A broken polyline made of four connected segments. Point L is at the lower left. A segment rises from L up to point M near the upper left. From M, a segment slopes down to point P near the lower middle. From P, a segment rises up to point Q near the upper middle. From Q, a segment slopes down to point R on the right. The letters L, M, P, Q, and R are written near the corresponding points. No arrows, tick marks, shading, or measurements are visible.
[/DIAGRAM]
Ans5.
150\u00b0
[TEXT]
Ans6. P Q
[/TEXT]
Ans7.
Ans8.
[DIAGRAM]
A handwritten angle sketch. One ray slopes down from the upper left toward a vertex near the middle of the page. From that vertex, another ray extends horizontally to the right. The number "140\u00b0" is written to the right of the vertex, above the horizontal ray.
[/DIAGRAM]
A second handwritten angle sketch. One ray is a vertical line descending from near the upper middle of the page to a vertex lower down. The number "95\u00b0" is written to the right of the vertical ray and near the horizontal ray.
"""


# Cleaned OCR captured from the second s3p1/s3p2 dump (Ans5 header missing,
# polyline diagram emitted BEFORE Ans4's header, 150-degree sketch narrated as
# prose inside Ans4's raw chunk).
S3_RUN2_CLEANED = """[TEXT]
Ans1: 1+1=2 , 1+2=3 , 1+3=4 , 1+4=5 , 1+5=6
[/TEXT]
Ans2.
Powers of 2
2^1 = 2
2^2 = 4
2^3 = 6
2^4 = 8
2^5 = 10
Powers of 3
3^1 = 3
3^2 = 6
3^3 = 9
3^4 = 12
3^5 = 15
Ans3: multiply the triangular
Triangular number multiply of 6 add 1
4 6x1 = 6 6+1 = 7
3 6x3 = 18 18+1 = 19
6 6x6 = 36 36+1 = 37
10 6x10 = 60 60+1 = 61
15 6x15 = 90 90+1 = 91
[DIAGRAM]
A small zigzag line drawing with five labeled points. Starting at the lower left is point L. A segment slopes up from L to point M near the upper left. From M, a segment slopes down to point P near the middle lower area. From P, a segment slopes up to point Q near the upper middle-right. From Q, a segment slopes down to point R at the lower right. The labels visible are L, M, P, Q, and R.
[/DIAGRAM]
Ans4:
line segments
LM, MP, PQ, QR
point P & R
A clock-angle style sketch. At a common vertex near the left side, two rays extend outward. A large circular arc is drawn around the outside on the left side of the vertex. Near the center-right of the sketch, the number 150 is written.
[TEXT]
Ans6. P Q
[/TEXT]
Ans7.
Ans8.
[DIAGRAM]
A single slanted line segment slopes down toward the right to a vertex. From that vertex, a straight horizontal line extends to the right. The number "140\u00b0" is written to the right of the vertex along the horizontal line.
[/DIAGRAM]
A single straight vertical line segment extends upward from a lower point on the page. The number "95\u00b0" is written to the right of the lower vertex.
"""


# The same sheet under the new OCR contract: q= attribution on every block,
# including a deliberately misordered diagram (q=4 before the q=3 text) and a
# q=? block recovered by the prefixed-header rung.
S3_Q_ATTRIBUTED = """[TEXT q=1]
Ans1: 1+1=2 , 1+2=3 , 1+3=4 , 1+4=5 , 1+5=6
[/TEXT]
[TEXT q=?]
Ans2.
Powers of 2
2^1 = 2
Powers of 3
3^1 = 3
[/TEXT]
[DIAGRAM q=4]
A broken polyline made of four connected segments with points L, M, P, Q, and R.
[/DIAGRAM]
[TEXT q=3]
Ans3: multiply the triangular
6x6 = 36 36+1 = 37
[/TEXT]
[TEXT q=4]
Ans4.
line segments
LM, MP, PQ, QR
[/TEXT]
[DIAGRAM q=5]
Two rays meet at a vertex; 150\u00b0 is written near the angle arc.
[/DIAGRAM]
[TEXT q=6]
Ans6. P Q
[/TEXT]
[TEXT q=7]
Ans7.
[/TEXT]
[DIAGRAM q=8]
An angle sketch with 140\u00b0 written at the vertex.
[/DIAGRAM]
[DIAGRAM q=8]
An angle sketch with 95\u00b0 written at the vertex.
[/DIAGRAM]
"""


# Legacy fully-untagged sheet (no [TEXT]/[DIAGRAM] anywhere) — exercises the
# legacy flat-header path, which must stay intact.
LEGACY_STEMS = {
    "1": "Find the area of a circle of radius 7 cm.",
    "2": "Find the perimeter of the same circle.",
    "3": "Find the volume of a sphere of radius 7 cm.",
}
LEGACY_UNTAGGED = (
    "1. Area of circle r = 7\n"
    "A = pi r^2\n"
    "3.14 * 49 = 153.86\n"
    "final A = 154 cm^2\n"
    "2. Perimeter = 44 cm\n"
    "3. Volume = 1437.33 cm^3"
)


@dataclass
class EvalCase:
    name: str
    ocr: str
    stems: dict[str, str]
    # key -> markers that must all be inside that key's slice (and only there)
    expected: dict[str, list[str]]
    # keys that must NOT appear in the output at all
    absent: list[str] = field(default_factory=list)
    # why some ground-truth keys are excluded from the denominator
    excluded_note: str = ""


CASES = [
    EvalCase(
        name="s3_run1_partial_tags",
        ocr=S3_RUN1_CLEANED,
        stems=S3_STEMS,
        expected={
            "1": ["1+1=2"],
            "2": ["Powers of 2", "2^1 = 2"],
            "3": ["multiply the triangular", "6x6 = 36"],
            "4": ["LM, MP, PQ, QR", "broken polyline"],
            "5": ["150\u00b0"],
            "6": ["P Q"],
            "8": ["140\u00b0", "95\u00b0"],
        },
        absent=["7"],
    ),
    EvalCase(
        name="s3_run2_missing_ans5",
        ocr=S3_RUN2_CLEANED,
        stems=S3_STEMS,
        expected={
            "1": ["1+1=2"],
            "2": ["Powers of 2", "2^1 = 2"],
            "3": ["multiply the triangular", "6x6 = 36"],
            "4": ["LM, MP, PQ, QR", "zigzag"],
            "6": ["P Q"],
            "8": ["140\u00b0", "95\u00b0"],
        },
        absent=["7"],
        excluded_note=(
            "Q5's 150-degree sketch was narrated as untagged prose inside "
            "Ans4's raw chunk with no header — unattributable at the text "
            "layer; recoverable only via OCR q= attribution."
        ),
    ),
    EvalCase(
        name="s3_q_attributed_contract",
        ocr=S3_Q_ATTRIBUTED,
        stems=S3_STEMS,
        expected={
            "1": ["1+1=2"],
            "2": ["Powers of 2", "2^1 = 2"],
            "3": ["multiply the triangular", "6x6 = 36"],
            "4": ["LM, MP, PQ, QR", "broken polyline"],
            "5": ["150\u00b0"],
            "6": ["P Q"],
            "8": ["140\u00b0", "95\u00b0"],
        },
        absent=["7"],
    ),
    EvalCase(
        name="legacy_untagged_algebra",
        ocr=LEGACY_UNTAGGED,
        stems=LEGACY_STEMS,
        expected={
            "1": ["153.86", "154 cm^2"],
            "2": ["44 cm"],
            "3": ["1437.33"],
        },
    ),
]


def _score_case(case: EvalCase) -> tuple[int, int, list[str]]:
    """Return (correct, attributable, failure descriptions) for one case."""
    slices = slice_answer_sheet(case.ocr, _mk_questions(case.stems))
    failures: list[str] = []
    correct = 0
    for key, markers in case.expected.items():
        own = slices.get(key, "")
        ok = all(marker in own for marker in markers)
        for marker in markers:
            for other_key, other in slices.items():
                if other_key != key and marker in other:
                    ok = False
                    failures.append(
                        f"{case.name}: marker {marker!r} for Q{key} leaked into Q{other_key}"
                    )
        if ok:
            correct += 1
        else:
            missing = [m for m in markers if m not in own]
            if missing:
                failures.append(
                    f"{case.name}: Q{key} missing markers {missing}; got: {own[:80]!r}"
                )
    for key in case.absent:
        if slices.get(key, "").strip():
            failures.append(
                f"{case.name}: Q{key} must be absent/empty but got {slices[key][:80]!r}"
            )
    return correct, len(case.expected), failures


def test_slicer_ownership_accuracy_gate():
    total_correct = 0
    total_attributable = 0
    all_failures: list[str] = []
    breakdown: list[str] = []
    for case in CASES:
        correct, attributable, failures = _score_case(case)
        total_correct += correct
        total_attributable += attributable
        all_failures.extend(failures)
        breakdown.append(f"{case.name}: {correct}/{attributable}")

    accuracy = total_correct / total_attributable if total_attributable else 0.0
    report = " | ".join(breakdown) + f" | aggregate={accuracy:.2%}"
    print(report)
    assert accuracy >= 0.9, (
        f"slicer ownership accuracy {accuracy:.2%} below 90% gate\n"
        + report
        + "\n"
        + "\n".join(all_failures)
    )


def test_absent_keys_stay_absent():
    """No-attempt questions must never receive invented slices in any case."""
    for case in CASES:
        slices = slice_answer_sheet(case.ocr, _mk_questions(case.stems))
        for key in case.absent:
            assert not slices.get(key, "").strip(), (
                f"{case.name}: Q{key} should be absent, got {slices[key][:80]!r}"
            )
