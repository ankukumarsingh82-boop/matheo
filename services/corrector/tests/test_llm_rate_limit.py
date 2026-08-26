"""Unit tests for marking LLM rate-limit helpers."""

from __future__ import annotations

import httpx

from app.llm import (
    MARKING_LLM_RETRY_BASE_DELAY_S,
    MARKING_LLM_RETRY_MAX_DELAY_S,
    _is_connection_error,
    _is_rate_limit_error,
    _rate_limit_delay,
    _retry_after_seconds,
)


class _FakeHeaders(dict):
    def get(self, key, default=None):  # noqa: ANN001
        for candidate in (key, key.lower(), key.title()):
            if candidate in self:
                return super().get(candidate)
        return default


class _FakeResponse:
    def __init__(self, retry_after: str | None):
        self.headers = _FakeHeaders()
        if retry_after is not None:
            self.headers["retry-after"] = retry_after


class _FakeRateLimitError(Exception):
    def __init__(self, message: str, retry_after: str | None = None):
        super().__init__(message)
        self.response = _FakeResponse(retry_after)


def test_detects_rate_limit_markers():
    assert _is_rate_limit_error(Exception("Error code: 429 - rate_limit_exceeded"))
    assert _is_rate_limit_error(Exception("Too Many Requests"))
    assert not _is_rate_limit_error(Exception("validation failed"))


def test_detects_wrapped_rate_limit_cause():
    root = _FakeRateLimitError("Error code: 429 - rate limit exceeded")
    wrapped = RuntimeError("structured failed")
    wrapped.__cause__ = root
    assert _is_rate_limit_error(wrapped)


def test_retry_after_from_header():
    exc = _FakeRateLimitError("rate limited", retry_after="12")
    assert _retry_after_seconds(exc) == 12.0


def test_rate_limit_delay_caps_and_grows():
    exc = Exception("rate_limit_exceeded")
    first = _rate_limit_delay(exc, 0)
    second = _rate_limit_delay(exc, 1)
    assert first == MARKING_LLM_RETRY_BASE_DELAY_S
    assert second == MARKING_LLM_RETRY_BASE_DELAY_S * 2
    assert _rate_limit_delay(exc, 10) == MARKING_LLM_RETRY_MAX_DELAY_S


def test_rate_limit_delay_honours_retry_after_header():
    exc = _FakeRateLimitError("rate limited", retry_after="25")
    assert _rate_limit_delay(exc, 0) == 25.0


def test_rate_limit_delay_caps_long_retry_after():
    exc = _FakeRateLimitError("rate limited", retry_after="120")
    assert _rate_limit_delay(exc, 0) == MARKING_LLM_RETRY_MAX_DELAY_S


def test_connection_errors_are_detected():
    assert _is_connection_error(httpx.ConnectTimeout("timed out"))
    assert _is_connection_error(ConnectionError("reset"))
    wrapped = RuntimeError("outer")
    wrapped.__cause__ = httpx.ConnectError("no route")
    assert _is_connection_error(wrapped)
    assert not _is_connection_error(ValueError("bad json"))
