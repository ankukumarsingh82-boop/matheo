# Math Helper Service

Python AI solving and assessment service used by the main NestJS backend.

## Local Setup

```bash
npm run math-helper:install
npm run dev:math-helper
```

The root `npm run dev` starts this service together with the backend and frontend.

The NestJS backend calls it through `MATH_HELPER_URL`, defaulting to `http://127.0.0.1:8000`.

Wrong-note OCR uses Azure OpenAI via `AZURE_OPENAI_API_KEY` and `AZURE_OPENAI_ENDPOINT`/`AZURE_OPENAI_INSTANCE`; `MATH_OCR_DEPLOYMENT` defaults to `gpt-5.4-mini`.

## Data Sources

- Static curriculum JSON lives in `services/math-helper/data/ncert`.
- CBSE marking-scheme seed data lives in `services/data/markingScheme` and is retrieved by topic/concept, not class level.
- Student learning profile is supplied by the NestJS backend from Prisma/Postgres.
- The local JSON student store is only used if this Python service is called directly with a `userId` and no injected `studentProfile`.

## Marking Scheme Vector Index

Use pgvector-backed retrieval for CBSE step-wise marking schemes:

```bash
cd services/math-helper/app
python seed_marking_schemes.py
```

This creates/upserts `MarkingScheme` rows and `marking_scheme_chunks` embeddings from `services/data/markingScheme/cbse_marking_schemes_general_seed.json`. If Postgres or embeddings are unavailable, the solver falls back to local JSON ranking.
