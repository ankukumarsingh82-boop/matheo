from __future__ import annotations

import asyncio
import json
import logging
import os
import re
from typing import TypeVar

from langchain_core.messages import HumanMessage
from langchain_openai import AzureChatOpenAI
from pydantic import AliasChoices, BaseModel, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)

T = TypeVar("T", bound=BaseModel)

REASONING_MODEL_PREFIXES = ("gpt-5", "o1", "o3", "o4")
MARKING_LLM_MAX_ATTEMPTS = max(1, int(os.getenv("MARKING_LLM_MAX_ATTEMPTS", "3")))
MARKING_LLM_RETRY_BASE_DELAY_S = 2.0
RATE_LIMIT_MARKERS = ("429", "rate limit", "too many requests", "too_many_requests")


def _is_rate_limit_error(exc: Exception) -> bool:
    message = str(exc).lower()
    return any(marker in message for marker in RATE_LIMIT_MARKERS)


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
_marking_llm: AzureChatOpenAI | None = None


def _marking_deployment() -> str:
    return os.getenv("MARKING_LLM_DEPLOYMENT", settings.azure_openai_deployment).strip()


def _is_reasoning_model(deployment: str) -> bool:
    lowered = deployment.lower()
    return any(lowered.startswith(prefix) for prefix in REASONING_MODEL_PREFIXES)


def get_chat_llm() -> AzureChatOpenAI:
    global _llm
    if _llm is None:
        kwargs: dict = {
            "azure_deployment": settings.azure_openai_deployment,
            "api_version": settings.azure_openai_api_version,
            "azure_endpoint": _resolved_azure_endpoint(),
            "api_key": settings.azure_openai_api_key,
        }
        if not _is_reasoning_model(settings.azure_openai_deployment):
            kwargs["temperature"] = 0
        _llm = AzureChatOpenAI(**kwargs)
    return _llm


def get_marking_llm() -> AzureChatOpenAI:
    """Dedicated LLM for grading — prefers temperature=0 for consistency."""
    global _marking_llm
    if _marking_llm is None:
        deployment = _marking_deployment()
        kwargs: dict = {
            "azure_deployment": deployment,
            "api_version": settings.azure_openai_api_version,
            "azure_endpoint": _resolved_azure_endpoint(),
            "api_key": settings.azure_openai_api_key,
        }
        if not _is_reasoning_model(deployment):
            kwargs["temperature"] = 0
        _marking_llm = AzureChatOpenAI(**kwargs)
    return _marking_llm


def _extract_json_text(content: str) -> str:
    text = content.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if fence_match:
        return fence_match.group(1).strip()
    return text


async def structured(prompt: str, schema: type[T], retries: int = 1) -> T:
    """Invoke chat LLM with structured output; retry on rate limits and parse failures."""
    return await _structured_with_llm(get_chat_llm(), prompt, schema, retries)


async def structured_marking(prompt: str, schema: type[T], retries: int = 1) -> T:
    """Structured output using the marking-tuned LLM (temperature=0 when supported)."""
    return await _structured_with_llm(get_marking_llm(), prompt, schema, retries)


async def _structured_with_llm(
    llm: AzureChatOpenAI,
    prompt: str,
    schema: type[T],
    retries: int = 1,
) -> T:
    last_error: Exception | None = None
    max_attempts = max(retries + 1, MARKING_LLM_MAX_ATTEMPTS)

    for attempt in range(max_attempts):
        try:
            structured_llm = llm.with_structured_output(schema)
            result = await structured_llm.ainvoke([HumanMessage(content=prompt)])
            return schema.model_validate(result)
        except Exception as exc:
            last_error = exc
            if _is_rate_limit_error(exc) and attempt < max_attempts - 1:
                delay = MARKING_LLM_RETRY_BASE_DELAY_S * (2**attempt)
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
            logger.warning("Structured output attempt %s failed: %s", attempt + 1, exc)
            try:
                raw = await llm.ainvoke([HumanMessage(content=prompt)])
                content = raw.content if isinstance(raw.content, str) else str(raw.content)
                parsed = json.loads(_extract_json_text(content))
                return schema.model_validate(parsed)
            except Exception as fallback_exc:
                last_error = fallback_exc
                if _is_rate_limit_error(fallback_exc) and attempt < max_attempts - 1:
                    delay = MARKING_LLM_RETRY_BASE_DELAY_S * (2**attempt)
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

    raise RuntimeError(f"Failed to get structured output after {max_attempts} attempts") from last_error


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
