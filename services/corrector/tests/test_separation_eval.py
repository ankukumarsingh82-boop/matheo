"""Gate: the new separation architecture must beat the frozen old path on fixtures."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from eval.separation.run_separation_eval import aggregate, evaluate_all  # noqa: E402


def test_new_path_beats_old_on_aggregate():
    results = evaluate_all()
    assert aggregate(results, "new") > aggregate(results, "old")


def test_new_path_not_worse_on_any_fixture():
    results = evaluate_all()
    regressions = {
        name: scores
        for name, scores in results.items()
        if scores["new"]["composite"] < scores["old"]["composite"]
    }
    assert not regressions, f"new path regressed on: {regressions}"


def test_new_path_fixes_known_failures():
    results = evaluate_all()
    # Decimal trap and re-attempt were pure slicer bugs: new path must be perfect.
    assert results["decimal_trap"]["new"]["composite"] == 1.0
    assert results["reattempt"]["new"]["composite"] == 1.0
    # MCQ selection must land in studentAnswer on the new path.
    assert results["mcq_selected"]["new"]["answer_acc"] == 1.0
    # Hallucinated work for a blank question must not be a confident attempt.
    assert results["hallucinated_blank"]["new"]["coverage_acc"] == 1.0


def test_new_mapper_fixes_known_mapping_failures():
    results = evaluate_all()
    # Consistent student misnumbering must be rescued by the offset rung.
    assert results["offset_numbering"]["new"]["mapping_acc"] == 1.0
    assert results["offset_numbering"]["old"]["mapping_acc"] < 1.0
    # Parent-only work must be shared with published subparts.
    assert results["parent_only_subparts"]["new"]["mapping_acc"] == 1.0
    assert results["parent_only_subparts"]["old"]["mapping_acc"] < 1.0
