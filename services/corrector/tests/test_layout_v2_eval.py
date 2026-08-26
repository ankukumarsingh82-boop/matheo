from eval.run_layout_v2_eval import (
    GROUND_TRUTH_PATH,
    build_synthetic_analyze_result,
    evaluate,
)
import json


def test_synthetic_class10_paper_meets_acceptance_gate() -> None:
    ground_truth = json.loads(GROUND_TRUTH_PATH.read_text(encoding="utf-8"))
    report = evaluate(build_synthetic_analyze_result(), ground_truth)
    assert report["segments_ok"] is True
    assert report["segment_count"] == 38
    assert report["figure_fail"] == 0
    assert report["marks_ok"] >= 36
    assert report["pass"] is True
