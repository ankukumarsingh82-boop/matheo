"""Local-only LLM/OCR prompt dumps for the single-student inspect harness.

Gated by ``CORRECTOR_TRACE_DIR``. Never dumps API keys — only prompt bodies and
parsed/response payloads. Safe to leave unused in production when the env is unset.
"""

from __future__ import annotations

import itertools
import json
import logging
import os
import re
import threading
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path
from typing import Any, Iterator

logger = logging.getLogger(__name__)

_trace_label: ContextVar[str] = ContextVar("corrector_trace_label", default="")
_counter_lock = threading.Lock()
_counter = itertools.count(1)


def get_trace_dir() -> Path | None:
    raw = (os.getenv("CORRECTOR_TRACE_DIR") or "").strip()
    if not raw:
        return None
    path = Path(raw).expanduser()
    try:
        path.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        logger.warning("CORRECTOR_TRACE_DIR=%s is not writable: %s", raw, exc)
        return None
    return path


def get_trace_label() -> str:
    return _trace_label.get().strip()


@contextmanager
def trace_label(label: str) -> Iterator[None]:
    """Tag subsequent dump filenames with a short label (e.g. ``mark_q1``)."""
    token = _trace_label.set((label or "").strip())
    try:
        yield
    finally:
        _trace_label.reset(token)


def _safe_token(value: str, fallback: str = "call") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", (value or "").strip())
    cleaned = cleaned.strip("._-")
    return (cleaned[:80] if cleaned else fallback)


def next_trace_seq() -> int:
    with _counter_lock:
        return next(_counter)


def reset_trace_counter_for_tests() -> None:
    """Reset the filename sequence counter (unit tests only)."""
    global _counter
    with _counter_lock:
        _counter = itertools.count(1)


def write_trace(
    kind: str,
    *,
    prompt: str | None = None,
    response: Any = None,
    label: str | None = None,
) -> Path | None:
    """Write ``{nnn}_{label}_{kind}_prompt.txt`` and/or ``_response.json``.

    Returns the stem path used (without suffix), or None when tracing is off.
    """
    trace_dir = get_trace_dir()
    if trace_dir is None:
        return None

    seq = next_trace_seq()
    tag = _safe_token(label if label is not None else get_trace_label(), fallback=kind)
    kind_token = _safe_token(kind, fallback="call")
    stem = trace_dir / f"{seq:03d}_{tag}_{kind_token}"

    try:
        if prompt is not None:
            (stem.with_name(stem.name + "_prompt.txt")).write_text(prompt, encoding="utf-8")
        if response is not None:
            response_path = stem.with_name(stem.name + "_response.json")
            if isinstance(response, (dict, list)):
                payload = response
            elif hasattr(response, "model_dump"):
                payload = response.model_dump()
            else:
                payload = {"text": str(response)}
            response_path.write_text(
                json.dumps(payload, ensure_ascii=False, indent=2, default=str),
                encoding="utf-8",
            )
    except OSError as exc:
        logger.warning("Failed to write CORRECTOR_TRACE dump %s: %s", stem, exc)
        return None
    return stem
