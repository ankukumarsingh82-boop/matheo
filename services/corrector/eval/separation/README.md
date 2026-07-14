# Answer-separation + mapping eval

Compares the **old** architecture (regex slicer fast path that skips the LLM
at fixed confidence 0.78, longer-text-wins merge, exact-key-only mapper)
against the **new** one (hardened slicer, always-LLM with slice anchors,
coverage guard with one targeted retry, n-gram grounding guard,
grounding-scored merge, priority-ladder mapper with variant / offset /
content / parent rescue rungs) on golden fixtures. Scoring runs on the
**mapper output** — the exact per-question payload the AI marker receives.

The old path is a frozen verbatim copy of the pre-overhaul
`answer_slicer.py` and `question_answer_mapper.py` embedded in
`run_separation_eval.py`, so the comparison stays stable as the app code
evolves.

The LLM step is simulated with canned per-fixture responses
(`llm_items` / `llm_retry_items` in `fixtures.json`) so results are
deterministic and CI-runnable. The eval measures the architecture —
slicing, path selection, validation, merging — not live model quality.

## Run

```bash
cd services/corrector
python eval/separation/run_separation_eval.py   # prints the table
pytest tests/test_separation_eval.py            # gates new >= old
```

## Fixtures

| fixture | failure mode covered |
|---|---|
| `loadtest_seven_q` | representative 7-question sheet (load-test `solution-a.pdf` style): full header coverage used to trigger the LLM-skipping fast path — raw slices, no `studentAnswer`, fixed 0.78 confidence |
| `decimal_trap` | work line starting `3.14` parsed as the header of Q3, stealing Q1's tail and hiding Q3's real work |
| `reattempt` | second attempt at Q2 later in the sheet dropped by longer-chunk-wins and bleeding into Q3's slice |
| `missing_headers` | unlabeled continuation work + an LLM omission exercising the coverage retry |
| `mcq_selected` | `SELECTED: B` must land in `studentAnswer`, not stay buried in `studentWork` |
| `hallucinated_blank` | LLM invents work for an unattempted question; grounding guard must cap confidence below the 0.65 review threshold |
| `offset_numbering` | student numbered answers 4..6 against a setup renumbered 1..3; the mapper's consistent-offset rung must rescue all three |
| `parent_only_subparts` | all case-study work written under `3.` while the setup publishes `3(i)/3(ii)`; parent work must be shared with the subparts |
| `blank_question` | header written with no work must not become a confident "attempt" |

## Metrics

Per question, computed on the mapper output, matched on alphanumeric content
(robust to LaTeX repair):

- `coverage_acc` — attempted questions detected as attempted; unattempted
  ones not reported as confident attempts (extraction confidence ≥ 0.65).
- `work_recall` — fraction of golden `must_contain` tokens present in the
  final `studentWork`/`studentAnswer`.
- `work_precision` — fraction of golden `must_not_contain` tokens absent
  (question echoes, other questions' work).
- `answer_acc` — `studentAnswer` equals the golden answer where defined.
- `mapping_acc` — strict per-question binary: the question ended up with
  exactly its own complete work, or was correctly left blank.
- `composite` — mean of the metrics defined for the fixture.

## Recorded results (2026-07-14, after mapping overhaul)

```
fixture                 old composite  new composite  detail (new)
------------------------------------------------------------------
loadtest_seven_q                0.600          1.000  coverage_acc=1.00, work_recall=1.00, work_precision=1.00, answer_acc=1.00, mapping_acc=1.00
decimal_trap                    0.542          1.000  coverage_acc=1.00, work_recall=1.00, work_precision=1.00, mapping_acc=1.00
reattempt                       0.583          1.000  coverage_acc=1.00, work_recall=1.00, work_precision=1.00, mapping_acc=1.00
missing_headers                 0.750          1.000  coverage_acc=1.00, work_recall=1.00, work_precision=1.00, mapping_acc=1.00
mcq_selected                    0.750          1.000  coverage_acc=1.00, work_recall=1.00, answer_acc=1.00, mapping_acc=1.00
hallucinated_blank              0.667          1.000  coverage_acc=1.00, work_recall=1.00, mapping_acc=1.00
offset_numbering                0.000          1.000  coverage_acc=1.00, work_recall=1.00, mapping_acc=1.00
parent_only_subparts            0.333          1.000  coverage_acc=1.00, work_recall=1.00, mapping_acc=1.00
blank_question                  0.778          1.000  coverage_acc=1.00, work_recall=1.00, mapping_acc=1.00
------------------------------------------------------------------
AGGREGATE                       0.556          1.000
```

The new path is gated in `tests/test_separation_eval.py`: it must beat the
old path on aggregate, must not regress on any fixture, and the mapper must
score 1.0 `mapping_acc` on the offset and parent-only fixtures. Note the
perfect new-path score reflects canned LLM output; live-model accuracy is
measured separately with the full-pipeline load test after all stages are
updated.
