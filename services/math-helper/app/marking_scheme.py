from __future__ import annotations

import json
import os
import re
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from llm import embed_text, embed_texts

try:
    import asyncpg
except ImportError:  # pragma: no cover - optional in local fallback mode
    asyncpg = None


APP_DIR = Path(__file__).resolve().parent
DATA_DIR = APP_DIR.parents[1] / "data" / "markingScheme"
SEED_FILES = [
    DATA_DIR / "cbse_marking_schemes_general_seed.json",
    DATA_DIR / "cbse_marking_schemes_from_zip_with_classlevel_seed.json",
]


def _tokens(value: str) -> set[str]:
    return {
        token
        for token in re.findall(r"[a-zA-Z0-9]+", value.lower())
        if len(token) > 1
    }


def _score(query: str, text: str) -> float:
    query_tokens = _tokens(query)
    text_tokens = _tokens(text)
    if not query_tokens or not text_tokens:
        return 0
    overlap = len(query_tokens & text_tokens)
    return overlap / max(len(query_tokens), len(text_tokens))


@lru_cache(maxsize=1)
def load_seed_marking_schemes() -> list[dict[str, Any]]:
    schemes: dict[str, dict[str, Any]] = {}
    for seed_file in SEED_FILES:
        if not seed_file.exists():
            continue
        with seed_file.open("r", encoding="utf-8") as f:
            data = json.load(f)
        for scheme in data.get("markingSchemes", []) or []:
            normalized = _normalize_scheme(scheme)
            if normalized.get("id"):
                schemes[normalized["id"]] = normalized
    return list(schemes.values())


@lru_cache(maxsize=1)
def load_seed_chunks() -> dict[str, list[dict[str, Any]]]:
    chunks_by_scheme: dict[str, list[dict[str, Any]]] = {}
    for seed_file in SEED_FILES:
        if not seed_file.exists():
            continue
        with seed_file.open("r", encoding="utf-8") as f:
            data = json.load(f)
        for chunk in data.get("chunks", []) or []:
            scheme_id = chunk.get("markingSchemeId") or chunk.get("marking_scheme_id")
            if not scheme_id:
                continue
            chunks_by_scheme.setdefault(str(scheme_id), []).append(_normalize_chunk(chunk))
    return chunks_by_scheme


def _normalize_scheme(scheme: dict[str, Any]) -> dict[str, Any]:
    # classLevel may exist in source files, but current retrieval and DB schema are class-independent.
    return {
        "id": str(scheme.get("id")),
        "board": scheme.get("board", "CBSE"),
        "subject": scheme.get("subject", "Math"),
        "chapter": scheme.get("chapter"),
        "topic": scheme.get("topic"),
        "concept": scheme.get("concept"),
        "source": scheme.get("source"),
        "sourcePaperCodes": scheme.get("sourcePaperCodes", []),
        "question": scheme.get("question") or "CBSE marking scheme entry",
        "answer": scheme.get("answer"),
        "totalMarks": scheme.get("totalMarks") or 1,
        "rubric": scheme.get("rubric", {}) or {},
    }


def _normalize_chunk(chunk: dict[str, Any]) -> dict[str, Any]:
    metadata = chunk.get("metadata", {}) or {}
    metadata.pop("classLevel", None)
    return {
        "markingSchemeId": str(chunk.get("markingSchemeId") or chunk.get("marking_scheme_id")),
        "board": chunk.get("board", "CBSE"),
        "subject": chunk.get("subject", "Math"),
        "chapter": chunk.get("chapter"),
        "topic": chunk.get("topic"),
        "concept": chunk.get("concept"),
        "content": chunk.get("content") or "",
        "metadata": metadata,
    }


def build_scheme_content(scheme: dict[str, Any]) -> str:
    rubric = scheme.get("rubric", {}) or {}
    steps = rubric.get("steps", []) or []
    mistakes = rubric.get("commonMistakes", []) or []
    tags = rubric.get("tags", []) or []

    step_text = " ".join(
        f"Step {step.get('order')}: {step.get('description')} ({step.get('marks')} marks). "
        f"Accept: {', '.join(step.get('acceptableAnswers', []) or [])}."
        for step in steps
    )
    mistake_text = " ".join(
        f"Mistake: {item.get('mistake')}. Feedback: {item.get('feedback')}."
        for item in mistakes
    )

    return "\n".join(
        str(part)
        for part in [
            scheme.get("board"),
            scheme.get("subject"),
            scheme.get("chapter"),
            scheme.get("topic"),
            scheme.get("concept"),
            scheme.get("question"),
            scheme.get("answer"),
            rubric.get("questionPattern"),
            step_text,
            mistake_text,
            " ".join(tags),
        ]
        if part
    )


def _query_text(question: str, detected: dict[str, Any]) -> str:
    return "\n".join(
        part
        for part in [
            f"Chapter: {detected.get('chapter')}" if detected.get("chapter") else "",
            f"Topic: {detected.get('topic')}" if detected.get("topic") else "",
            f"Concepts: {', '.join(detected.get('concepts', []) or [])}",
            f"Question: {question}",
        ]
        if part
    )


def summarize_scheme(scheme: dict[str, Any], score: float | None = None) -> dict[str, Any]:
    rubric = scheme.get("rubric", {}) or {}
    result = {
        "id": str(scheme.get("id")),
        "board": scheme.get("board", "CBSE"),
        "subject": scheme.get("subject", "Math"),
        "chapter": scheme.get("chapter"),
        "topic": scheme.get("topic"),
        "concept": scheme.get("concept"),
        "source": scheme.get("source"),
        "question": scheme.get("question"),
        "answer": scheme.get("answer"),
        "totalMarks": scheme.get("totalMarks"),
        "rubric": rubric,
    }
    if score is not None:
        result["similarity"] = round(float(score), 4)
    return result


async def retrieve_marking_scheme_context(
    question: str,
    detected: dict[str, Any] | None = None,
    limit: int = 3,
) -> dict[str, Any]:
    detected = detected or {}
    query = _query_text(question, detected)

    pgvector_matches = await _retrieve_pgvector(query, limit)
    if pgvector_matches:
        return {
            "source": "pgvector",
            "query": query,
            "selected": pgvector_matches[0],
            "matches": pgvector_matches,
        }

    fallback_matches = _retrieve_seed_fallback(query, detected, limit)
    return {
        "source": "seed-json-fallback",
        "query": query,
        "selected": fallback_matches[0] if fallback_matches else None,
        "matches": fallback_matches,
    }


async def _retrieve_pgvector(query: str, limit: int) -> list[dict[str, Any]]:
    database_url = os.getenv("DATABASE_URL")
    if not database_url or asyncpg is None:
        return []

    try:
        embedding = await embed_text(query)
        if len(embedding) != 1536:
            return []
        vector = "[" + ",".join(f"{value:.8f}" for value in embedding) + "]"
        conn = await _connect_db(database_url)
        try:
            rows = await conn.fetch(
                """
                SELECT
                  ms.id,
                  ms.board,
                  ms.subject,
                  ms.chapter,
                  ms.topic,
                  ms.concept,
                  ms.source,
                  ms.question,
                  ms.answer,
                  ms."totalMarks",
                  ms.rubric,
                  1 - (msc.embedding <=> $1::vector) AS similarity
                FROM marking_scheme_chunks msc
                JOIN "MarkingScheme" ms ON ms.id = msc.marking_scheme_id
                WHERE msc.board = 'CBSE' AND msc.subject = 'Math'
                ORDER BY msc.embedding <=> $1::vector
                LIMIT $2
                """,
                vector,
                limit,
            )
        finally:
            await conn.close()
    except Exception:
        return []

    return [summarize_scheme(_row_to_scheme(row), row["similarity"]) for row in rows]


def _row_to_scheme(row: Any) -> dict[str, Any]:
    rubric = row["rubric"]
    if isinstance(rubric, str):
        rubric = json.loads(rubric)
    return {
        "id": str(row["id"]),
        "board": row["board"],
        "subject": row["subject"],
        "chapter": row["chapter"],
        "topic": row["topic"],
        "concept": row["concept"],
        "source": row["source"],
        "question": row["question"],
        "answer": row["answer"],
        "totalMarks": row["totalMarks"],
        "rubric": rubric,
    }


def _retrieve_seed_fallback(
    query: str,
    detected: dict[str, Any],
    limit: int,
) -> list[dict[str, Any]]:
    chapter = str(detected.get("chapter") or "").lower()
    topic = str(detected.get("topic") or "").lower()
    concepts = " ".join(detected.get("concepts", []) or []).lower()

    ranked: list[tuple[float, dict[str, Any]]] = []
    for scheme in load_seed_marking_schemes():
        content = build_scheme_content(scheme)
        score = _score(query, content)
        if chapter and chapter in str(scheme.get("chapter") or "").lower():
            score += 0.25
        if topic and topic in str(scheme.get("topic") or "").lower():
            score += 0.35
        if concepts:
            concept_text = f"{scheme.get('concept', '')} {scheme.get('topic', '')}".lower()
            score += min(0.35, _score(concepts, concept_text))
        if score > 0:
            ranked.append((score, scheme))

    ranked.sort(key=lambda item: item[0], reverse=True)
    return [summarize_scheme(scheme, score) for score, scheme in ranked[:limit]]


async def seed_pgvector_index() -> dict[str, Any]:
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL is required to seed marking scheme vectors.")
    if asyncpg is None:
        raise RuntimeError("asyncpg is required to seed marking scheme vectors.")

    schemes = load_seed_marking_schemes()
    chunks_by_scheme = load_seed_chunks()
    if not schemes:
        return {"insertedSchemes": 0, "insertedChunks": 0}

    conn = await _connect_db(database_url)
    inserted_chunks = 0
    batch_size = max(1, int(os.getenv("MARKING_SCHEME_EMBED_BATCH_SIZE", "64")))
    skip_existing = os.getenv("MARKING_SCHEME_SKIP_EXISTING", "0") == "1"
    try:
        await _ensure_schema(conn)
        print(
            f"Loaded {len(schemes)} marking schemes. Preparing chunks for embedding...",
            flush=True,
        )

        chunk_records: list[dict[str, Any]] = []
        for scheme in schemes:
            await _upsert_scheme(conn, scheme)
            if skip_existing:
                existing_count = await conn.fetchval(
                    "SELECT count(*) FROM marking_scheme_chunks WHERE marking_scheme_id = $1::uuid",
                    scheme["id"],
                )
                if existing_count:
                    continue
            else:
                await conn.execute(
                    "DELETE FROM marking_scheme_chunks WHERE marking_scheme_id = $1::uuid",
                    scheme["id"],
                )
            chunks = chunks_by_scheme.get(scheme["id"]) or [_scheme_as_chunk(scheme)]
            for chunk in chunks:
                content = chunk.get("content") or build_scheme_content(scheme)
                chunk_records.append(
                    {
                        "schemeId": scheme["id"],
                        "board": chunk.get("board") or scheme.get("board", "CBSE"),
                        "subject": chunk.get("subject") or scheme.get("subject", "Math"),
                        "chapter": chunk.get("chapter") or scheme.get("chapter"),
                        "topic": chunk.get("topic") or scheme.get("topic"),
                        "concept": chunk.get("concept") or scheme.get("concept"),
                        "content": content,
                        "metadata": {
                            **(chunk.get("metadata", {}) or {}),
                            "sourcePaperCodes": scheme.get("sourcePaperCodes", []),
                        },
                    }
                )

        total_chunks = len(chunk_records)
        print(
            f"Embedding {total_chunks} marking-scheme chunks in batches of {batch_size}...",
            flush=True,
        )

        for start in range(0, total_chunks, batch_size):
            batch = chunk_records[start:start + batch_size]
            embeddings = await embed_texts([record["content"] for record in batch])
            rows = []
            for record, embedding in zip(batch, embeddings):
                if len(embedding) != 1536:
                    raise RuntimeError(
                        "Marking scheme embeddings must be 1536-dimensional. "
                        "Use AI_EMBEDDING_MODEL=text-embedding-ada-002 or update the SQL vector dimension."
                    )
                vector = "[" + ",".join(f"{value:.8f}" for value in embedding) + "]"
                rows.append((
                    record["schemeId"],
                    record["board"],
                    record["subject"],
                    record["chapter"],
                    record["topic"],
                    record["concept"],
                    record["content"],
                    vector,
                    json.dumps(record["metadata"]),
                ))

            await conn.executemany(
                """
                INSERT INTO marking_scheme_chunks
                  (marking_scheme_id, board, subject, chapter, topic, concept, content, embedding, metadata)
                VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::vector, $9::jsonb)
                """,
                rows,
            )
            inserted_chunks += len(rows)
            print(f"Indexed {inserted_chunks}/{total_chunks} chunks", flush=True)
    finally:
        await conn.close()

    return {"insertedSchemes": len(schemes), "insertedChunks": inserted_chunks}


def _scheme_as_chunk(scheme: dict[str, Any]) -> dict[str, Any]:
    return {
        "markingSchemeId": scheme["id"],
        "board": scheme.get("board", "CBSE"),
        "subject": scheme.get("subject", "Math"),
        "chapter": scheme.get("chapter"),
        "topic": scheme.get("topic"),
        "concept": scheme.get("concept"),
        "content": build_scheme_content(scheme),
        "metadata": {},
    }


async def _connect_db(database_url: str) -> Any:
    dsn, schema = _strip_prisma_schema(database_url)
    timeout = float(os.getenv("DATABASE_CONNECT_TIMEOUT_SECONDS", "30"))
    try:
        conn = await asyncpg.connect(dsn=dsn, timeout=timeout)
    except TimeoutError as exc:
        raise RuntimeError(
            f"Timed out connecting to PostgreSQL at {_database_target(dsn)}. "
            "Check that the database is running, reachable from this machine, "
            "and DATABASE_URL points to the correct host/port. For Azure Postgres, allow this client IP in "
            "firewall rules or run the seed from the same VNet/private endpoint as the database. For local dev, "
            "run `docker compose up -d postgres`."
        ) from exc
    if schema and re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", schema):
        await conn.execute(f'SET search_path TO "{schema}"')
    return conn


def _database_target(database_url: str) -> str:
    parts = urlsplit(database_url)
    host = parts.hostname or "unknown-host"
    port = parts.port or 5432
    database = parts.path.lstrip("/") or "unknown-db"
    return f"{host}:{port}/{database}"


def _strip_prisma_schema(database_url: str) -> tuple[str, str | None]:
    parts = urlsplit(database_url)
    query = parse_qsl(parts.query, keep_blank_values=True)
    schema = None
    has_sslmode = False
    filtered: list[tuple[str, str]] = []
    for key, value in query:
        if key == "schema":
            schema = value
        else:
            if key == "sslmode":
                has_sslmode = True
            filtered.append((key, value))
    if parts.hostname and parts.hostname.endswith(".postgres.database.azure.com") and not has_sslmode:
        filtered.append(("sslmode", "require"))
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(filtered), parts.fragment)), schema


async def _ensure_schema(conn: Any) -> None:
    await conn.execute("CREATE EXTENSION IF NOT EXISTS vector")
    await conn.execute("CREATE EXTENSION IF NOT EXISTS pgcrypto")
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS "MarkingScheme" (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          board TEXT NOT NULL DEFAULT 'CBSE',
          subject TEXT NOT NULL DEFAULT 'Math',
          chapter TEXT,
          topic TEXT,
          concept TEXT,
          source TEXT,
          question TEXT NOT NULL,
          answer TEXT,
          "totalMarks" INTEGER NOT NULL,
          rubric JSONB NOT NULL,
          "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
          "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    await conn.execute((DATA_DIR / "marking_scheme_no_classlevel_schema.sql").read_text(encoding="utf-8"))


async def _upsert_scheme(conn: Any, scheme: dict[str, Any]) -> None:
    await conn.execute(
        """
        INSERT INTO "MarkingScheme"
          (id, board, subject, chapter, topic, concept, source, question, answer, "totalMarks", rubric, "createdAt", "updatedAt")
        VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, now(), now())
        ON CONFLICT (id) DO UPDATE SET
          board = EXCLUDED.board,
          subject = EXCLUDED.subject,
          chapter = EXCLUDED.chapter,
          topic = EXCLUDED.topic,
          concept = EXCLUDED.concept,
          source = EXCLUDED.source,
          question = EXCLUDED.question,
          answer = EXCLUDED.answer,
          "totalMarks" = EXCLUDED."totalMarks",
          rubric = EXCLUDED.rubric,
          "updatedAt" = now()
        """,
        scheme["id"],
        scheme.get("board", "CBSE"),
        scheme.get("subject", "Math"),
        scheme.get("chapter"),
        scheme.get("topic"),
        scheme.get("concept"),
        scheme.get("source"),
        scheme.get("question"),
        scheme.get("answer"),
        scheme.get("totalMarks"),
        json.dumps(scheme.get("rubric", {})),
    )
