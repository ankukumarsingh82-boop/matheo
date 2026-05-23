import json
import os

from langchain_openai import AzureChatOpenAI, ChatOpenAI
from pydantic import BaseModel


def make_llm():
    provider = os.getenv("AI_LLM_PROVIDER", "openai").lower()

    if provider == "azure-openai":
        endpoint = os.getenv("AZURE_OPENAI_ENDPOINT")

        # Optional fallback if you pass only AZURE_OPENAI_INSTANCE=mathema-aoai-xxxx
        if not endpoint:
            instance = os.environ["AZURE_OPENAI_INSTANCE"]
            endpoint = f"https://{instance}.openai.azure.com/"

        return AzureChatOpenAI(
            azure_deployment=os.getenv("AZURE_OPENAI_DEPLOYMENT", "gpt-4o"),
            api_version=os.getenv("AZURE_OPENAI_API_VERSION", "2024-10-21-preview"),
            azure_endpoint=endpoint,
            api_key=os.environ["AZURE_OPENAI_API_KEY"],
            temperature=0,
        )

    return ChatOpenAI(
        model=os.getenv("OPENAI_MODEL", "gpt-5-mini"),
        temperature=0,
    )


llm = make_llm()


async def structured(prompt: str, schema: type[BaseModel]):
    response = await llm.ainvoke(prompt)
    text = response.content.strip()

    if text.startswith("```"):
        text = text.replace("```json", "").replace("```", "").strip()

    data = json.loads(text)
    return schema.model_validate(data)
