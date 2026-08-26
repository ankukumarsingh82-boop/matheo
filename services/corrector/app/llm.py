from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import threading
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Iterator, Sequence, TypeVar

import httpx
from langchain_core.messages import HumanMessage
from langchain_openai import AzureChatOpenAI
from pydantic import AliasChoices, BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.concurrency_limits import clamp_int
from app.trace import get_trace_label, write_trace

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

REASONING_MODEL_PREFIXES = ("gpt-5", "o1", "o3", "o4")
# Azure TPM limits often need tens of seconds to recover — short 2s/4s waits
# burned the attempt budget and surfaced as "Failed to get structured output".
# Per HTTP request: keep total wall time short so Nest/fetch does not abort.
# Nest owns the longer cool-down between full pipeline retries.
MARKING_LLM_MAX_ATTEMPTS = max(1, int(os.getenv("MARKING_LLM_MAX_ATTEMPTS", "3")))
MARKING_LLM_RETRY_BASE_DELAY_S = float(os.getenv("MARKING_LLM_RETRY_BASE_DELAY_S", "15"))
MARKING_LLM_RETRY_MAX_DELAY_S = float(os.getenv("MARKING_LLM_RETRY_MAX_DELAY_S", "45"))
GRADING_MAX_CHAT_LLM_CALLS = clamp_int("GRADING_MAX_CHAT_LLM_CALLS", default=150, lo=1, hi=200)
RATE_LIMIT_MARKERS = ("429", "rate limit", "too many requests", "too_many_requests", "rate_limit_exceeded")


class _ChatLlmBudget:
    """Mutable shared budget; ContextVar copies keep the same object across Tasks."""

    __slots__ = ("remaining", "_lock")

    def __init__(self, remaining: int) -> None:
        self.remaining = remaining
        self._lock = threading.Lock()

    def consume(self) -> None:
        with self._lock:
            if self.remaining <= 0:
                raise RuntimeError(
                    f"Grading chat LLM call budget exceeded (limit={GRADING_MAX_CHAT_LLM_CALLS}). "
                    "Aborting to prevent runaway cost."
                )
            self.remaining -= 1


# None = no budget (worksheet extract, solve, etc.).
_chat_llm_budget: ContextVar[_ChatLlmBudget | None] = ContextVar(
    "chat_llm_budget",
    default=None,
)


@contextmanager
def chat_llm_budget(max_calls: int | None = None) -> Iterator[None]:
    """Bound chat ``structured()`` invocations for one homework extract/mark request."""
    limit = GRADING_MAX_CHAT_LLM_CALLS if max_calls is None else min(200, max(1, int(max_calls)))
    token = _chat_llm_budget.set(_ChatLlmBudget(limit))
    try:
        yield
    finally:
        _chat_llm_budget.reset(token)


def _consume_chat_llm_budget() -> None:
    budget = _chat_llm_budget.get()
    if budget is None:
        return
    budget.consume()


def _is_rate_limit_error(exc: BaseException) -> bool:
    message = str(exc).lower()
    if any(marker in message for marker in RATE_LIMIT_MARKERS):
        return True
    # Walk the exception chain — LangChain wraps openai.RateLimitError.
    cause = exc.__cause__ or getattr(exc, "__context__", None)
    return _is_rate_limit_error(cause) if isinstance(cause, BaseException) else False


def _is_connection_error(exc: BaseException) -> bool:
    """True for transport-level failures (connection never established / dropped)."""
    current: BaseException | None = exc
    seen: set[int] = set()
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        if isinstance(current, (httpx.TransportError, ConnectionError, asyncio.TimeoutError)):
            return True
        if type(current).__name__ in ("APIConnectionError", "APITimeoutError"):
            return True
        current = current.__cause__ or getattr(current, "__context__", None)
    return False


def _retry_after_seconds(exc: BaseException) -> float | None:
    """Prefer Azure/OpenAI Retry-After when present; else parse the message."""
    current: BaseException | None = exc
    seen: set[int] = set()
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        response = getattr(current, "response", None)
        headers = getattr(response, "headers", None) if response is not None else None
        if headers is not None and hasattr(headers, "get"):
            raw = headers.get("retry-after") or headers.get("Retry-After")
            if raw is not None:
                try:
                    return max(0.0, float(raw))
                except (TypeError, ValueError):
                    pass
        match = re.search(r"retry after (\d+(?:\.\d+)?)\s*seconds?", str(current), re.I)
        if match:
            return float(match.group(1))
        current = current.__cause__ or getattr(current, "__context__", None)
    return None


def _rate_limit_delay(exc: BaseException, attempt: int) -> float:
    hinted = _retry_after_seconds(exc)
    if hinted is not None and hinted > 0:
        return min(
            MARKING_LLM_RETRY_MAX_DELAY_S,
            max(hinted, MARKING_LLM_RETRY_BASE_DELAY_S),
        )
    exponential = MARKING_LLM_RETRY_BASE_DELAY_S * (2**attempt)
    return min(MARKING_LLM_RETRY_MAX_DELAY_S, exponential)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env", "../../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    azure_openai_api_key: str = ""
    azure_openai_endpoint: str = ""
    azure_openai_instance: str = ""
    math_ocr_deployment: str = Field(
        default="gpt-5.4-mini",
        validation_alias=AliasChoices("MATH_OCR_DEPLOYMENT", "AZURE_OPENAI_VISION_DEPLOYMENT"),
    )
    math_ocr_azure_api_version: str = Field(
        default="preview",
        validation_alias="MATH_OCR_AZURE_API_VERSION",
    )
    math_ocr_timeout_ms: int = 600_000
    # Publish-time figure captions: falls back to the vision (OCR) deployment,
    # then the chat deployment. Set when a stronger vision model is provisioned.
    diagram_describe_deployment: str = Field(
        default="",
        validation_alias="DIAGRAM_DESCRIBE_DEPLOYMENT",
    )
    diagram_describe_api_version: str = Field(
        default="",
        validation_alias="DIAGRAM_DESCRIBE_API_VERSION",
    )
    # Publish-time question solver (one call per question). Stronger than marking.
    solver_deployment: str = Field(
        default="gpt-5.4-mini",
        validation_alias=AliasChoices("SOLVER_DEPLOYMENT", "AZURE_OPENAI_SOLVER_DEPLOYMENT"),
    )
    solver_api_version: str = Field(
        default="",
        validation_alias="SOLVER_API_VERSION",
    )
    ai_llm_provider: str = "azure-openai"
    azure_openai_deployment: str = Field(
        default="gpt-5-mini",
        validation_alias=AliasChoices("AZURE_OPENAI_CHAT_DEPLOYMENT", "AZURE_OPENAI_DEPLOYMENT"),
    )
    ai_llm_model: str = "gpt-5-mini"
    azure_openai_api_version: str = "2024-08-01-preview"
    corrector_timeout_ms: int = 300_000
    site_auth_username: str = "teacher"
    site_auth_password: str = ""


settings = Settings()

def _resolved_azure_endpoint() -> str:
    endpoint = settings.azure_openai_endpoint.strip()
    if endpoint:
        return endpoint.rstrip("/")
    instance = settings.azure_openai_instance.strip()
    if not instance:
        return ""
    if instance.startswith("http"):
        return instance.rstrip("/")
    return f"https://{instance}.openai.azure.com"


_llm: AzureChatOpenAI | None = None
_llm_by_deployment: dict[tuple[str, str], AzureChatOpenAI] = {}


def _is_reasoning_model(deployment: str) -> bool:
    lowered = deployment.lower()
    return any(lowered.startswith(prefix) for prefix in REASONING_MODEL_PREFIXES)


def _build_llm(deployment: str, api_version: str) -> AzureChatOpenAI:
    kwargs: dict = {
        "azure_deployment": deployment,
        "api_version": api_version,
        "azure_endpoint": _resolved_azure_endpoint(),
        "api_key": settings.azure_openai_api_key,
        # Own rate-limit backoff in structured(); SDK micro-retries burn the
        # TPM window and make our attempt budget expire in seconds.
        "max_retries": 0,
    }
    if not _is_reasoning_model(deployment):
        kwargs["temperature"] = 0
    return AzureChatOpenAI(**kwargs)


def get_chat_llm() -> AzureChatOpenAI:
    global _llm
    if _llm is None:
        _llm = _build_llm(
            settings.azure_openai_deployment,
            settings.azure_openai_api_version,
        )
    return _llm


def get_llm_for(
    deployment: str | None = None,
    api_version: str | None = None,
) -> AzureChatOpenAI:
    """Cached chat client for a non-default Azure deployment (e.g. a stronger vision model)."""
    resolved_deployment = (deployment or "").strip() or settings.azure_openai_deployment
    resolved_version = (api_version or "").strip() or settings.azure_openai_api_version
    if (
        resolved_deployment == settings.azure_openai_deployment
        and resolved_version == settings.azure_openai_api_version
    ):
        return get_chat_llm()
    key = (resolved_deployment, resolved_version)
    client = _llm_by_deployment.get(key)
    if client is None:
        client = _build_llm(resolved_deployment, resolved_version)
        _llm_by_deployment[key] = client
    return client


def diagram_describe_deployment() -> tuple[str, str]:
    """(deployment, api_version) for publish-time figure captions.

    DIAGRAM_DESCRIBE_DEPLOYMENT wins; otherwise the vision/OCR deployment, which
    is the strongest image-capable model normally provisioned. Its API version
    differs from the chat one, so the pair always travels together.
    """
    explicit = settings.diagram_describe_deployment.strip()
    if explicit:
        version = (
            settings.diagram_describe_api_version.strip()
            or settings.azure_openai_api_version
        )
        return explicit, version
    vision = settings.math_ocr_deployment.strip()
    if vision:
        return vision, settings.math_ocr_azure_api_version
    return settings.azure_openai_deployment, settings.azure_openai_api_version


def solver_deployment() -> tuple[str, str]:
    """(deployment, api_version) for publish-time question solving.

    SOLVER_DEPLOYMENT / AZURE_OPENAI_SOLVER_DEPLOYMENT win; default gpt-5.4-mini
    (stronger than marking gpt-5-mini). Uses the chat API version unless
    SOLVER_API_VERSION is set — solver goes through structured() chat completions.
    """
    deployment = settings.solver_deployment.strip() or "gpt-5.4-mini"
    version = settings.solver_api_version.strip() or settings.azure_openai_api_version
    return deployment, version


def _extract_json_text(content: str) -> str:
    text = content.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if fence_match:
        return fence_match.group(1).strip()
    return text


def _dump_structured_trace(prompt: str, schema: type[T], result: T) -> None:
    schema_name = getattr(schema, "__name__", "Structured")
    label = get_trace_label() or schema_name
    write_trace(
        schema_name,
        prompt=prompt,
        response=result,
        label=label,
    )


async def structured(
    prompt: str,
    schema: type[T],
    retries: int = 1,
    images: Sequence[dict[str, str]] | None = None,
    deployment: str | None = None,
    api_version: str | None = None,
) -> T:
    """Invoke chat LLM with structured output; retry on rate limits and parse failures.

    Optional `images` entries are `{mimeType, dataBase64, label?}` and are attached as
    multimodal image_url parts so marking can see teacher diagram references.
    `deployment`/`api_version` route this one call to a non-default Azure deployment.
    """
    _consume_chat_llm_budget()
    llm = get_llm_for(deployment, api_version)
    last_error: Exception | None = None
    max_attempts = max(retries + 1, MARKING_LLM_MAX_ATTEMPTS)

    def _message_content():
        if not images:
            return prompt
        parts: list[dict[str, Any]] = [{"type": "text", "text": prompt}]
        for image in images:
            mime = (image.get("mimeType") or "image/jpeg").strip() or "image/jpeg"
            data = (image.get("dataBase64") or "").strip()
            if not data:
                continue
            label = (image.get("label") or "").strip()
            if label:
                parts.append({"type": "text", "text": f"Question diagram reference ({label}):"})
            parts.append(
                {
                    "type": "image_url",
                    "image_url": {"url": f"data:{mime};base64,{data}"},
                }
            )
        return parts

    for attempt in range(max_attempts):
        try:
            structured_llm = llm.with_structured_output(schema)
            result = await structured_llm.ainvoke([HumanMessage(content=_message_content())])
            validated = schema.model_validate(result)
            _dump_structured_trace(prompt, schema, validated)
            return validated
        except Exception as exc:
            last_error = exc
            if _is_rate_limit_error(exc) and attempt < max_attempts - 1:
                delay = _rate_limit_delay(exc, attempt)
                logger.warning(
                    "Marking LLM rate limited (attempt %s/%s), retrying in %.1fs",
                    attempt + 1,
                    max_attempts,
                    delay,
                )
                await asyncio.sleep(delay)
                continue
            # Rate-limit on last attempt (or non-retryable): do not stack a JSON
            # fallback invoke that would double-burn under 429 storms.
            if _is_rate_limit_error(exc):
                break
            if _is_connection_error(exc) and attempt < max_attempts - 1:
                delay = min(30.0, 2.0 * (2**attempt))
                logger.warning(
                    "Marking LLM connection error (attempt %s/%s), retrying in %.1fs",
                    attempt + 1,
                    max_attempts,
                    delay,
                )
                await asyncio.sleep(delay)
                continue
            logger.warning("Structured output attempt %s failed: %s", attempt + 1, exc)
            try:
                raw = await llm.ainvoke([HumanMessage(content=_message_content())])
                content = raw.content if isinstance(raw.content, str) else str(raw.content)
                parsed = json.loads(_extract_json_text(content))
                validated = schema.model_validate(parsed)
                _dump_structured_trace(prompt, schema, validated)
                return validated
            except Exception as fallback_exc:
                last_error = fallback_exc
                if _is_rate_limit_error(fallback_exc) and attempt < max_attempts - 1:
                    delay = _rate_limit_delay(fallback_exc, attempt)
                    logger.warning(
                        "Marking LLM rate limited on JSON fallback (attempt %s/%s), retrying in %.1fs",
                        attempt + 1,
                        max_attempts,
                        delay,
                    )
                    await asyncio.sleep(delay)
                    continue
                if _is_rate_limit_error(fallback_exc):
                    break
                logger.warning("JSON fallback attempt %s failed: %s", attempt + 1, fallback_exc)

    detail = str(last_error).strip() if last_error else "unknown error"
    if last_error is not None and _is_rate_limit_error(last_error):
        raise RuntimeError(
            f"Marking LLM rate limited after {max_attempts} attempts: {detail}"
        ) from last_error
    raise RuntimeError(
        f"Failed to get structured output after {max_attempts} attempts: {detail}"
    ) from last_error


def get_ocr_config() -> dict[str, str | int]:
    endpoint = _resolved_azure_endpoint()
    if not endpoint:
        raise RuntimeError(
            "Azure OpenAI endpoint is not configured. Set AZURE_OPENAI_ENDPOINT or AZURE_OPENAI_INSTANCE.",
        )
    if not settings.azure_openai_api_key:
        raise RuntimeError("Azure OpenAI API key is not configured (AZURE_OPENAI_API_KEY).")
    return {
        "api_key": settings.azure_openai_api_key,
        "endpoint": endpoint,
        "deployment": settings.math_ocr_deployment,
        "api_version": settings.math_ocr_azure_api_version,
        "timeout_ms": settings.math_ocr_timeout_ms,
    }
