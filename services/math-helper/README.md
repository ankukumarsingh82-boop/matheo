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

This creates/upserts `MarkingScheme` rows and `marking_scheme_chunks` embeddings from all supported seed JSON files under `services/data/markingScheme`, including files that contain `classLevel`. The service intentionally ignores `classLevel` for now: DB rows, vector chunks, and retrieval are based on board/subject/topic/concept/question content.

If Postgres or embeddings are unavailable, the solver falls back to local JSON ranking.

## Azure OpenAI

For Azure OpenAI, set these variables in the root `.env`, the server app settings, and the math-helper app settings:

```bash
AI_LLM_PROVIDER=azure-openai
AI_LLM_MODEL=<chat-deployment-name>
AZURE_OPENAI_API_KEY=<key>
AZURE_OPENAI_ENDPOINT=https://<resource>.openai.azure.com/
AZURE_OPENAI_DEPLOYMENT=<chat-deployment-name>
AZURE_OPENAI_API_VERSION=2024-10-21-preview

AI_EMBEDDING_PROVIDER=azure-openai
AI_EMBEDDING_MODEL=text-embedding-ada-002
AZURE_OPENAI_EMBEDDING_DEPLOYMENT=text-embedding-ada-002
```

`AZURE_OPENAI_DEPLOYMENT` and `AZURE_OPENAI_EMBEDDING_DEPLOYMENT` must be Azure deployment names, not just model family names, unless you named the deployments exactly like the models.

## Azure Postgres Deployment

The DB must be Azure Database for PostgreSQL Flexible Server with pgvector available. Apply migrations with the production `DATABASE_URL`, then seed embeddings from an environment that can reach both Azure Postgres and Azure OpenAI:

```bash
npm run sync:env
npm -w server exec -- prisma migrate deploy
npm run math-helper:seed-marking
```

If Azure blocks extensions, enable `vector` in the server extension allow-list before running the migration.
