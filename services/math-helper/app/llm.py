import json
import os
from pathlib import Path

from dotenv import load_dotenv
from langchain_openai import AzureChatOpenAI, AzureOpenAIEmbeddings, ChatOpenAI, OpenAIEmbeddings
from pydantic import BaseModel


load_dotenv(Path(__file__).resolve().parents[3] / ".env")
load_dotenv()


def _is_azure_provider(provider: str) -> bool:
    return provider.replace("_", "-") in {"azure", "azure-openai"}


def _has_azure_config() -> bool:
    return any(
        os.getenv(name)
        for name in (
            "AZURE_OPENAI_API_KEY",
            "AZURE_OPENAI_ENDPOINT",
            "AZURE_OPENAI_INSTANCE",
            "AZURE_OPENAI_DEPLOYMENT",
        )
    )


def _azure_endpoint() -> str:
    endpoint = os.getenv("AZURE_OPENAI_ENDPOINT")
    if endpoint:
        return endpoint

    instance = os.getenv("AZURE_OPENAI_INSTANCE")
    if not instance:
        raise ValueError("Set AZURE_OPENAI_ENDPOINT or AZURE_OPENAI_INSTANCE for Azure OpenAI.")

    return f"https://{instance}.openai.azure.com/"


def _azure_api_key() -> str | None:
    api_key = os.getenv("AZURE_OPENAI_API_KEY") or os.getenv("AI_LLM_API_KEY")
    if not api_key:
        raise ValueError("Set AZURE_OPENAI_API_KEY or AI_LLM_API_KEY for Azure OpenAI.")

    return api_key


def make_llm():
    provider = os.getenv("AI_LLM_PROVIDER", "openai").lower()

    if _is_azure_provider(provider) or (provider == "openai" and _has_azure_config()):
        return AzureChatOpenAI(
            azure_deployment=(
                os.getenv("AZURE_OPENAI_DEPLOYMENT")
                or os.getenv("AI_LLM_MODEL", "gpt-4o")
            ),
            api_version=os.getenv("AZURE_OPENAI_API_VERSION", "2024-10-21-preview"),
            azure_endpoint=_azure_endpoint(),
            api_key=_azure_api_key(),
            temperature=0,
        )

    return ChatOpenAI(
        model=os.getenv("OPENAI_MODEL") or os.getenv("AI_LLM_MODEL", "gpt-5-mini"),
        api_key=os.getenv("OPENAI_API_KEY") or os.getenv("AI_LLM_API_KEY"),
        temperature=0,
    )


llm = make_llm()
_embeddings = None


def make_embeddings():
    provider = os.getenv("AI_EMBEDDING_PROVIDER", os.getenv("AI_LLM_PROVIDER", "openai")).lower()

    if _is_azure_provider(provider) or (provider == "openai" and _has_azure_config()):
        return AzureOpenAIEmbeddings(
            azure_deployment=(
                os.getenv("AZURE_OPENAI_EMBEDDING_DEPLOYMENT")
                or os.getenv("AI_EMBEDDING_MODEL", "text-embedding-3-small")
            ),
            api_version=os.getenv("AZURE_OPENAI_API_VERSION", "2024-10-21-preview"),
            azure_endpoint=_azure_endpoint(),
            api_key=(
                os.getenv("AZURE_OPENAI_API_KEY")
                or os.getenv("AI_EMBEDDING_API_KEY")
                or _azure_api_key()
            ),
        )

    return OpenAIEmbeddings(
        model=os.getenv("AI_EMBEDDING_MODEL", "text-embedding-3-small"),
        api_key=(
            os.getenv("AI_EMBEDDING_API_KEY")
            or os.getenv("OPENAI_API_KEY")
            or os.getenv("AI_LLM_API_KEY")
        ),
    )


async def embed_text(text: str) -> list[float]:
    global _embeddings
    if _embeddings is None:
        _embeddings = make_embeddings()
    return await _embeddings.aembed_query(text)


async def structured(prompt: str, schema: type[BaseModel]):
    response = await llm.ainvoke(prompt)
    text = response.content.strip()

    if text.startswith("```"):
        text = text.replace("```json", "").replace("```", "").strip()

    data = json.loads(text)
    return schema.model_validate(data)
