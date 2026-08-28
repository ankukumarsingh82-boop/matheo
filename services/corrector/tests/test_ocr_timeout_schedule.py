from __future__ import annotations

import asyncio
import json

import httpx

import app.ocr as ocr_module
from app.ocr import (
    OCR_CONNECT_TIMEOUT_SCHEDULE_S,
    _parse_timeout_schedule,
    connect_timeout_for_attempt,
    ocr_request_timeout,
    ocr_single_file,
)
from app.schemas import UploadFileMeta


def test_default_schedule():
    assert OCR_CONNECT_TIMEOUT_SCHEDULE_S == [8.0, 14.0, 25.0]


def test_parse_valid_schedule():
    assert _parse_timeout_schedule("5, 10, 20", [8.0]) == [5.0, 10.0, 20.0]


def test_parse_garbage_falls_back_to_default():
    assert _parse_timeout_schedule("abc,def", [8.0, 14.0, 25.0]) == [8.0, 14.0, 25.0]


def test_parse_empty_falls_back_to_default():
    assert _parse_timeout_schedule("", [8.0, 14.0, 25.0]) == [8.0, 14.0, 25.0]


def test_attempt_1_uses_first_entry():
    assert connect_timeout_for_attempt(1) == 8.0


def test_attempt_2_uses_second_entry():
    assert connect_timeout_for_attempt(2) == 14.0


def test_attempt_beyond_schedule_clamps_to_last():
    assert connect_timeout_for_attempt(3) == 25.0
    assert connect_timeout_for_attempt(99) == 25.0


def test_attempt_zero_or_negative_clamps_to_first():
    assert connect_timeout_for_attempt(0) == 8.0
    assert connect_timeout_for_attempt(-5) == 8.0


def test_reasoning_timeout_uses_schedule():
    config = {"timeout_ms": 600_000}
    t1 = ocr_request_timeout(config, reasoning=True, attempt=1)
    t3 = ocr_request_timeout(config, reasoning=True, attempt=3)
    assert t1.connect == 8.0
    assert t3.connect == 25.0


def test_non_reasoning_timeout_caps_connect():
    config = {"timeout_ms": 600_000}
    t = ocr_request_timeout(config, reasoning=False, attempt=1)
    assert t.connect == 8.0
    assert t.read == 600.0


class _FakeResponse:
    status_code = 200
    headers: dict = {}

    def raise_for_status(self):
        pass

    def json(self):
        return {
            "output": [
                {
                    "type": "message",
                    "content": [
                        {
                            "type": "output_text",
                            "text": json.dumps({"text": "ok", "latex": "", "confidence": 0.9}),
                        }
                    ],
                }
            ]
        }


def test_transport_error_retries_same_effort(monkeypatch):
    sent_bodies: list[dict] = []
    calls = {"n": 0}

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def post(self, url, headers=None, json=None, timeout=None):
            calls["n"] += 1
            if calls["n"] == 1:
                raise httpx.ConnectTimeout("connect timed out")
            sent_bodies.append(json)
            return _FakeResponse()

    monkeypatch.setattr(ocr_module.httpx, "AsyncClient", _FakeClient)
    monkeypatch.setattr(
        ocr_module,
        "get_ocr_config",
        lambda: {
            "endpoint": "https://example.test",
            "api_version": "v1",
            "deployment": "gpt-test",
            "api_key": "k",
            "timeout_ms": 60_000,
        },
    )
    monkeypatch.setattr(ocr_module, "write_trace", lambda *a, **k: None)

    file = UploadFileMeta(filename="p1.png", content_type="image/png", data=b"x")
    asyncio.run(ocr_single_file(file, reasoning_effort="medium"))

    assert calls["n"] == 2
    assert sent_bodies[0].get("reasoning") == {"effort": "medium"}


def test_read_timeout_falls_back_reasoning_effort(monkeypatch):
    sent_bodies: list[str | None] = []
    calls = {"n": 0}

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *exc):
            return False

        async def post(self, url, headers=None, json=None, timeout=None):
            calls["n"] += 1
            sent_bodies.append((json or {}).get("reasoning", {}).get("effort"))
            if calls["n"] == 1:
                raise httpx.ReadTimeout("read timed out")
            return _FakeResponse()

    monkeypatch.setattr(ocr_module.httpx, "AsyncClient", _FakeClient)
    monkeypatch.setattr(
        ocr_module,
        "get_ocr_config",
        lambda: {
            "endpoint": "https://example.test",
            "api_version": "v1",
            "deployment": "gpt-test",
            "api_key": "k",
            "timeout_ms": 60_000,
        },
    )
    monkeypatch.setattr(ocr_module, "write_trace", lambda *a, **k: None)

    file = UploadFileMeta(filename="p1.png", content_type="image/png", data=b"x")
    asyncio.run(ocr_single_file(file, reasoning_effort="medium"))

    assert calls["n"] == 2
    assert sent_bodies == ["medium", "low"]
