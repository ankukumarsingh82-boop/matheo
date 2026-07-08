# AI Math Corrector Service

AI-powered CBSE/NCERT-style math exam corrector.

## Teacher wizard flow

1. **Extract questions** — OCR question paper, split into individual questions
2. **Set max marks** — teacher enters marks per question in the UI
3. **Mark candidates** — OCR answer sheets, map Q&A, LLM marks with conceptual weakness analysis

## Run

```bash
# From repo root (serves API + built UI on port 8765)
./scripts/start.sh
```

Or manually:

```bash
cd corrector-service
cp .env.example .env   # add Azure credentials
pip install -r requirements.txt
cd ../corrector-ui && npm install && npm run build
cd ../corrector-service
PYTHONPATH=. uvicorn app.main:app --host 0.0.0.0 --port 8765
```

Open **http://localhost:8765**

## API endpoints

### `POST /corrector/extract-questions`

Upload question paper only. Returns NDJSON stream with `question_setup_result`:

```json
{
  "questions": [...],
  "questionPaperOcr": {...}
}
```

| Field | Type | Required |
|-------|------|----------|
| `questionPaper` | file[] | yes |
| `stream` | bool | no (default true) |

### `POST /corrector/mark-candidates`

Mark multiple candidates against a setup with max marks.

| Field | Type | Required |
|-------|------|----------|
| `setup` | JSON `{questions, marks}` | yes |
| `candidates` | JSON `[{candidateId, candidateName}]` | yes |
| `answerSheet_{candidateId}` | file[] | yes per candidate |

Returns NDJSON: `stage`, `item_result`, `candidate_result`, `batch_result`, `error`.

Each `item_result` includes `marking` with `awardedMarks`, `conceptualWeaknesses`, `markingRationale`, etc.

## Tests

```bash
cd corrector-service
pip install pytest pytest-asyncio
PYTHONPATH=. python3 -m pytest tests/ -v
```

## Project structure

```
app/
  main.py                    # FastAPI endpoints
  pipeline.py                # marking orchestration
  question_setup_pipeline.py # question extraction
  question_answer_mapper.py  # Q↔A join
  ai_marking.py              # LLM marking engine
  ocr.py                     # Azure vision OCR
  question_extractor.py
  answer_extractor.py
  answer_slicer.py
  schemas.py
  llm.py
```
