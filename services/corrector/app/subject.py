"""Canonical subject → corrector prompt pack.

Stored class subjects are math | science | physics. Science classes (6–10)
upload Physics papers, so they share the Physics pack.
"""

from __future__ import annotations

from typing import Literal, Optional

CorrectorSubject = Literal["math", "physics"]


def normalize_subject(value: str | None) -> str | None:
    lower = (value or "").strip().lower()
    if not lower:
        return None
    if lower in {"math", "maths", "mathematics"}:
        return "math"
    if lower == "science":
        return "science"
    if lower == "physics":
        return "physics"
    return None


def corrector_subject(value: Optional[str] = None) -> CorrectorSubject:
    """Prompt pack id. Omitted/unknown defaults to math so legacy clients are unchanged."""
    canonical = normalize_subject(value)
    if canonical in {"science", "physics"}:
        return "physics"
    return "math"
