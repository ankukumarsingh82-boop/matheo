import json
import os
import re
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from llm import embed_text

try:
    import asyncpg
except ImportError:  # pragma: no cover - optional in local fallback mode
    asyncpg = None


APP_DIR = Path(__file__).resolve().parent
DATA_DIR = APP_DIR.parents[1] / "data" / "markingScheme"
SEED_FILE = DATA_DIR / "cbse_marking_schemes_general_seed.json"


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
    if not SEED_FILE.exists():
        return []
    with SEED_FILE.open("r", encoding="utf-8") as f:
        data = json.load(f)
    return data.get("markingSchemes", [])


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
    if not schemes:
        return {"insertedSchemes": 0, "insertedChunks": 0}

    conn = await _connect_db(database_url)
    inserted_chunks = 0
    try:
        await _ensure_schema(conn)
        for scheme in schemes:
            await _upsert_scheme(conn, scheme)
            await conn.execute(
                "DELETE FROM marking_scheme_chunks WHERE marking_scheme_id = $1::uuid",
                scheme["id"],
            )
            content = build_scheme_content(scheme)
            embedding = await embed_text(content)
            if len(embedding) != 1536:
                raise RuntimeError(
                    "Marking scheme embeddings must be 1536-dimensional. "
                    "Use AI_EMBEDDING_MODEL=text-embedding-ada-002 or update the SQL vector dimension."
                )
            vector = "[" + ",".join(f"{value:.8f}" for value in embedding) + "]"
            await conn.execute(
                """
                INSERT INTO marking_scheme_chunks
                  (marking_scheme_id, board, subject, chapter, topic, concept, content, embedding, metadata)
                VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8::vector, $9::jsonb)
                """,
                scheme["id"],
                scheme.get("board", "CBSE"),
                scheme.get("subject", "Math"),
                scheme.get("chapter"),
                scheme.get("topic"),
                scheme.get("concept"),
                content,
                vector,
                json.dumps({"sourcePaperCodes": scheme.get("sourcePaperCodes", [])}),
            )
            inserted_chunks += 1
    finally:
        await conn.close()

    return {"insertedSchemes": len(schemes), "insertedChunks": inserted_chunks}


async def _connect_db(database_url: str) -> Any:
    dsn, schema = _strip_prisma_schema(database_url)
    timeout = float(os.getenv("DATABASE_CONNECT_TIMEOUT_SECONDS", "10"))
    try:
        conn = await asyncpg.connect(dsn=dsn, timeout=timeout)
    except TimeoutError as exc:
        raise RuntimeError(
            f"Timed out connecting to PostgreSQL at {_database_target(dsn)}. "
            "Check that the database is running, reachable from this machine, "
            "and DATABASE_URL points to the correct host/port. For local dev, run `docker compose up -d postgres`."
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
    filtered: list[tuple[str, str]] = []
    for key, value in query:
        if key == "schema":
            schema = value
        else:
            filtered.append((key, value))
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
