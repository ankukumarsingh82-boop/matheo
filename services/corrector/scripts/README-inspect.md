# Single-student pipeline inspect harness

Use this when you want to **see every stage** of grading for one answer sheet
(OCR → regex slices → LLM extract → mapper → AI mark), including each LLM
prompt and response — without a multi-student load test.

## Prerequisites

1. Azure OpenAI credentials in `services/corrector/.env` (same as running the corrector).
2. A `gradingSetup` JSON (`questions` + `marks`) for the assignment.
3. One student answer sheet (PDF or image).

```bash
cd services/corrector
# ensure deps / venv exist
```

## Get a gradingSetup JSON

**From a published assignment (preferred):** copy `ClassAssignment.gradingSetup` from
the database, or from Nest when debugging publish. Shape:

```json
{
  "questions": [
    {
      "questionNumber": "1",
      "questionLabel": "Q1",
      "question": "...",
      "passage": null,
      "confidence": 1
    }
  ],
  "marks": [{ "questionNumber": "1", "maxMarks": 2 }]
}
```

**From loadtest publish:** `scripts/loadtest/last-assignment.json` stores assignment
ids after publish — it may **not** include full `gradingSetup`. Export setup from
Nest/DB, or temporarily write `grading-setup.json` from the teacher publish response
if available.

Save the file somewhere durable, e.g. `artifacts/inspect/setup.json`.

## Run

```bash
cd services/corrector
PYTHONPATH=. .venv/bin/python scripts/inspect_one_student.py \
  --setup /absolute/path/to/grading-setup.json \
  --answer /absolute/path/to/answer-sheet.pdf \
  --out ../../artifacts/inspect/run1
```

Optional:

- Repeat `--answer` for multiple pages/files.
- `--solve` also runs the model solver → `06-solutions.json`.
- `--name "Alice"` sets the candidate display name.

The script sets `CORRECTOR_TRACE_DIR` to `{out}/llm` automatically.

## Output layout

| Path | What to look for |
|------|------------------|
| `INDEX.md` | Start here — summary + walkthrough |
| `01-ocr.txt` | Full cleaned OCR |
| `02-slices.json` | Per-question regex slices |
| `02-slice-hints.txt` | Anchors passed into extract |
| `03-extract-items.json` | LLM-separated student work (+ `fidelityReverts` / `ocrRepairs`) |
| `03-telemetry.json` | Path / coverage / grounding / fidelity revert counts |
| `04-mapped.json` | Final Q↔A pairs + `matchedBy` |
| `05-item-results/q*.json` | Per-question marking |
| `05-candidate-result.json` | Totals + all items |
| `06-solutions.json` | Only with `--solve` |
| `llm/*_prompt.txt` + `*_response.json` | Every OCR / extract / mark / solve call |

## How to read findings

1. **OCR wrong** → `01-ocr.txt` and `llm/*_ocr_*`.
2. **Wrong question boundaries** → `02-slices.json` vs `03-extract-items.json`.
3. **Extract “fixed” student mistakes** → compare `01-ocr.txt` / `02-slices.json` with
   `03-extract-items.json`. Check `fidelityReverts` (OCR form restored) and
   `ocrRepairs` (handwriting glyph repairs kept, e.g. rare `q`→`a`).
   Telemetry fields: `fidelityReverts`, `ocrRepairsKept`.
4. **Wrong pairing** → `04-mapped.json` (`matchedBy`: number/label/offset/content/…).
5. **Unfair marks** → `05-item-results/` plus matching `llm/*_mark_q*_AiMarkingResult_*`.

### Fidelity semantics

The extract stage must **transcribe** student work, not correct it toward the question paper.

| Signal | Action |
|--------|--------|
| Same wrong token repeated in OCR (e.g. `a-bx` ×3) | Keep OCR form even if the question has `a+bx` |
| Confusable / inconsistent glyphs (e.g. mostly `a`, rare `q`) | Allow repair toward the consistent reading |
| Extract matches question but diverges from consistent OCR | Deterministic fidelity guard reverts the token |

When marks look wrong, always check whether extract diverged from OCR before blaming the marker.

## Notes

- Local / in-process only for full LLM dumps. Pointing at Azure later still needs the
  dump to happen in the process that calls the models (enable `CORRECTOR_TRACE_DIR`
  on that corrector process).
- Tracing is off when `CORRECTOR_TRACE_DIR` is unset — normal grading is unaffected.
