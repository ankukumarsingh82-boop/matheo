from __future__ import annotations

import asyncio
import json

from app.stream_utils import emit_heartbeat, heartbeat_while


def test_heartbeat_while_yields_during_long_task():
    events: list[str | int] = []

    async def slow() -> int:
        await asyncio.sleep(0.05)
        return 42

    async def collect():
        async for item in heartbeat_while(slow(), message="Working…", interval=0.01):
            events.append(item)

    asyncio.run(collect())

    assert events[-1] == 42
    assert any(isinstance(item, str) for item in events[:-1])


def test_emit_heartbeat_json():
    line = emit_heartbeat("Still processing…")
    parsed = json.loads(line.strip())
    assert parsed == {"type": "heartbeat", "stage": "Still processing…"}
