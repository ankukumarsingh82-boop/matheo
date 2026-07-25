"""Clamp env-backed concurrency / budget knobs so typos cannot open cost floods."""

from __future__ import annotations

import os


def clamp_int(
    env_name: str,
    default: int,
    lo: int,
    hi: int,
) -> int:
    """Parse ``env_name`` as int and clamp to ``[lo, hi]`` (inclusive)."""
    raw = os.getenv(env_name)
    if raw is None or not str(raw).strip():
        value = default
    else:
        try:
            value = int(str(raw).strip())
        except ValueError:
            value = default
    return min(hi, max(lo, value))
