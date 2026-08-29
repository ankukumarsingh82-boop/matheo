from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Awaitable
from typing import TypeVar

from app.schemas import HeartbeatEvent

T = TypeVar("T")

HEARTBEAT_INTERVAL_SECONDS = 5.0


def emit_heartbeat(message: str = "Still processing…", *, node: str | None = None) -> str:
    import json

    event = HeartbeatEvent(stage=message, node=node)
    return json.dumps(event.model_dump(exclude_none=True), ensure_ascii=False) + "\n"


async def heartbeat_while(
    coro: Awaitable[T],
    *,
    message: str = "Still processing…",
    interval: float = HEARTBEAT_INTERVAL_SECONDS,
    node: str | None = None,
) -> AsyncIterator[str | T]:
    """Yield heartbeat NDJSON lines while awaiting a long-running coroutine."""
    task = asyncio.create_task(coro)
    try:
        while not task.done():
            done, _ = await asyncio.wait({task}, timeout=interval)
            if task in done:
                break
            yield emit_heartbeat(message, node=node)
        yield await task
    except Exception:
        if not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        raise


async def run_with_heartbeats(
    coro: Awaitable[T],
    *,
    message: str = "Still processing…",
    interval: float = HEARTBEAT_INTERVAL_SECONDS,
) -> tuple[list[str], T]:
    """Run a coroutine, collecting heartbeat lines emitted while waiting."""
    heartbeats: list[str] = []
    result: T | None = None
    async for item in heartbeat_while(coro, message=message, interval=interval):
        if isinstance(item, str):
            heartbeats.append(item)
        else:
            result = item
    if result is None:
        raise RuntimeError("Coroutine did not return a result")
    return heartbeats, result
