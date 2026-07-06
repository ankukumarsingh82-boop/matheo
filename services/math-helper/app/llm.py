from __future__ import annotations

import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv
from langchain_openai import AzureChatOpenAI, AzureOpenAIEmbeddings, ChatOpenAI, OpenAIEmbeddings
from openai import APIConnectionError, APIError
from pydantic import BaseModel, ValidationError


load_dotenv(Path(__file__).resolve().parents[3] / ".env")
load_dotenv()


def _is_azure_provider(provider: str) -> bool:
    return provider.replace("_", "-") in {"azure", "azure-openai"}


def _has_azure_config() -> bool:
    return any(
        _clean_env(name)
        for name in (
            "AZURE_OPENAI_API_KEY",
            "AZURE_OPENAI_ENDPOINT",
            "AZURE_OPENAI_INSTANCE",
            "AZURE_OPENAI_DEPLOYMENT",
        )
    )


def _azure_endpoint() -> str:
    endpoint = _clean_env("AZURE_OPENAI_ENDPOINT")
    if endpoint:
        parts = urlsplit(endpoint)
        if parts.scheme and parts.netloc and parts.path.startswith("/openai/"):
            endpoint = f"{parts.scheme}://{parts.netloc}"
        return endpoint.rstrip("/") + "/"

    instance = _clean_env("AZURE_OPENAI_INSTANCE")
    if not instance:
        raise ValueError("Set AZURE_OPENAI_ENDPOINT or AZURE_OPENAI_INSTANCE for Azure OpenAI.")

    if instance.startswith(("http://", "https://")):
        return instance.rstrip("/") + "/"
    if instance.endswith(".openai.azure.com"):
        return f"https://{instance}/"

    return f"https://{instance}.openai.azure.com/"


def _azure_api_key() -> str | None:
    api_key = _clean_env("AZURE_OPENAI_API_KEY") or _clean_env("AI_LLM_API_KEY")
    if not api_key:
        raise ValueError("Set AZURE_OPENAI_API_KEY or AI_LLM_API_KEY for Azure OpenAI.")

    return api_key


def _clean_env(name: str) -> str | None:
    value = os.getenv(name)
    if value is None:
        return None

    value = value.strip()
    return value or None


def _azure_host() -> str:
    return urlsplit(_azure_endpoint()).netloc or "unknown-host"


def _chat_model_kwargs(model_name: str | None) -> dict:
    # Newer/reasoning models such as GPT-5 and o-series reject temperature.
    normalized = (model_name or "").strip().lower()
    if normalized.startswith(("gpt-5", "o1", "o3", "o4")):
        return {}
    return {"temperature": 0}


def _openai_api_key() -> str:
    api_key = _clean_env("OPENAI_API_KEY") or _clean_env("AI_LLM_API_KEY")
    if not api_key:
        raise RuntimeError("Missing OPENAI_API_KEY or AI_LLM_API_KEY for the math helper service.")
    return api_key


def _embedding_api_key() -> str:
    api_key = _clean_env("AI_EMBEDDING_API_KEY") or _clean_env("OPENAI_API_KEY") or _clean_env("AI_LLM_API_KEY")
    if not api_key:
        raise RuntimeError("Missing AI_EMBEDDING_API_KEY, OPENAI_API_KEY, or AI_LLM_API_KEY for embeddings.")
    return api_key


def make_llm():
    provider = os.getenv("AI_LLM_PROVIDER", "openai").strip().lower()

    if _is_azure_provider(provider) or (provider == "openai" and _has_azure_config()):
        deployment = os.getenv("AZURE_OPENAI_DEPLOYMENT") or os.getenv("AI_LLM_MODEL", "gpt-5-mini")
        return AzureChatOpenAI(
            azure_deployment=deployment,
            api_version=os.getenv("AZURE_OPENAI_API_VERSION", "2024-10-21-preview"),
            azure_endpoint=_azure_endpoint(),
            api_key=_azure_api_key(),
            **_chat_model_kwargs(os.getenv("AZURE_OPENAI_MODEL") or os.getenv("AI_LLM_MODEL") or deployment),
        )

    model = os.getenv("OPENAI_MODEL") or os.getenv("AI_LLM_MODEL", "gpt-5-mini")
    return ChatOpenAI(
        model=model,
        api_key=_openai_api_key(),
        **_chat_model_kwargs(model),
    )


_llm = None
_embeddings = None


def get_llm():
    global _llm
    if _llm is None:
        _llm = make_llm()
    return _llm


def make_embeddings():
    provider = os.getenv("AI_EMBEDDING_PROVIDER", os.getenv("AI_LLM_PROVIDER", "openai")).strip().lower()

    if _is_azure_provider(provider) or (provider == "openai" and _has_azure_config()):
        return AzureOpenAIEmbeddings(
            azure_deployment=(
                os.getenv("AZURE_OPENAI_EMBEDDING_DEPLOYMENT")
                or os.getenv("AI_EMBEDDING_MODEL", "text-embedding-ada-002")
            ),
            api_version=os.getenv("AZURE_OPENAI_API_VERSION", "2024-10-21-preview"),
            azure_endpoint=_azure_endpoint(),
            api_key=(
                _clean_env("AZURE_OPENAI_API_KEY")
                or _clean_env("AI_EMBEDDING_API_KEY")
                or _azure_api_key()
            ),
        )

    return OpenAIEmbeddings(
        model=os.getenv("AI_EMBEDDING_MODEL", "text-embedding-ada-002"),
        api_key=_embedding_api_key(),
    )


async def embed_text(text: str) -> list[float]:
    global _embeddings
    if _embeddings is None:
        _embeddings = make_embeddings()

    try:
        return await _embeddings.aembed_query(text)
    except APIConnectionError as exc:
        provider = os.getenv("AI_EMBEDDING_PROVIDER", os.getenv("AI_LLM_PROVIDER", "openai")).strip().lower()
        if _is_azure_provider(provider) or (provider == "openai" and _has_azure_config()):
            deployment = os.getenv("AZURE_OPENAI_EMBEDDING_DEPLOYMENT") or os.getenv(
                "AI_EMBEDDING_MODEL",
                "text-embedding-ada-002",
            )
            raise RuntimeError(
                "Could not connect to Azure OpenAI embeddings at "
                f"{_azure_host()} using deployment {deployment!r}. "
                "Check AZURE_OPENAI_ENDPOINT/AZURE_OPENAI_INSTANCE, firewall/private networking, proxy settings, "
                "and that the endpoint is only the resource base URL, e.g. https://<resource>.openai.azure.com/."
            ) from exc

        raise RuntimeError(
            "Could not connect to OpenAI embeddings. Check network/proxy settings and API key configuration."
        ) from exc


async def embed_texts(texts: list[str]) -> list[list[float]]:
    global _embeddings
    if _embeddings is None:
        _embeddings = make_embeddings()

    try:
        return await _embeddings.aembed_documents(texts)
    except APIConnectionError as exc:
        provider = os.getenv("AI_EMBEDDING_PROVIDER", os.getenv("AI_LLM_PROVIDER", "openai")).strip().lower()
        if _is_azure_provider(provider) or (provider == "openai" and _has_azure_config()):
            deployment = os.getenv("AZURE_OPENAI_EMBEDDING_DEPLOYMENT") or os.getenv(
                "AI_EMBEDDING_MODEL",
                "text-embedding-ada-002",
            )
            raise RuntimeError(
                "Could not connect to Azure OpenAI embeddings at "
                f"{_azure_host()} using deployment {deployment!r}. "
                "Check AZURE_OPENAI_ENDPOINT/AZURE_OPENAI_INSTANCE, firewall/private networking, proxy settings, "
                "and that the endpoint is only the resource base URL, e.g. https://<resource>.openai.azure.com/."
            ) from exc

        raise RuntimeError(
            "Could not connect to OpenAI embeddings. Check network/proxy settings and API key configuration."
        ) from exc


async def structured(prompt: str, schema: type[BaseModel]):
    try:
        result = await get_llm().with_structured_output(schema).ainvoke(prompt)
        if isinstance(result, schema):
            return result
        return schema.model_validate(result)
    except (NotImplementedError, AttributeError):
        pass
    except APIError as exc:
        raise RuntimeError(f"LLM request failed: {getattr(exc, 'message', str(exc))}") from exc

    try:
        response = await get_llm().ainvoke(prompt)
    except APIError as exc:
        raise RuntimeError(f"LLM request failed: {getattr(exc, 'message', str(exc))}") from exc

    text = response.content if isinstance(response.content, str) else str(response.content)
    text = text.strip()

    if text.startswith("```"):
        text = text.replace("```json", "").replace("```", "").strip()

    try:
        data = json.loads(text)
        return schema.model_validate(data)
    except json.JSONDecodeError as exc:
        raise RuntimeError("LLM returned non-JSON output for a structured math-helper step.") from exc
    except ValidationError as exc:
        raise RuntimeError(f"LLM returned JSON that did not match {schema.__name__}.") from exc
