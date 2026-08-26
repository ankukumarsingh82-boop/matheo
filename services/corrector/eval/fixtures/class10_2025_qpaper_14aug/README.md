# Class 10 2025 Q-paper 14 Aug (`30/6/2`) — layout-v2 eval fixture

`ground_truth.json` is the 38-question paper key (type, marks, figures, OR, case-study).

`di_response.json` currently holds **synthetic** Document Intelligence geometry that matches this paper's numbering, marks column, and figure placement so the harness runs offline. Replace it with a live cache when Azure DI is reachable:

```
cd services/corrector
PYTHONPATH=. .venv/bin/python eval/run_layout_v2_eval.py \
  --cache-di "/path/to/Class10_2025QPaper14Aug.pdf"
```

Or via the existing runner:

```
PYTHONPATH=. .venv/bin/python eval/run_eval.py --layout-v2
```

Acceptance to flip `EXTRACT_PIPELINE` default from `layout-v1` to `layout-v2`:

- 38/38 segments
- 0 mis-bound figures
- marks correct for ≥36/38

Downstream (manual, after a local flag flip): publish a v2 worksheet → run answer finding on 3 questions including one OR and one case study → submit one student PDF and confirm grading completes. That check proves `/corrector/homework/*` is untouched.
