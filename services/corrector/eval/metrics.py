"""Metrics helpers for worksheet extraction evaluation."""

from __future__ import annotations


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, start=1):
        curr = [i]
        for j, cb in enumerate(b, start=1):
            cost = 0 if ca == cb else 1
            curr.append(min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


def body_similarity(actual: str, expected_fragment: str) -> float:
    if not expected_fragment:
        return 1.0
    if expected_fragment in actual:
        return 1.0
    dist = levenshtein(actual, expected_fragment)
    denom = max(len(actual), len(expected_fragment), 1)
    return max(0.0, 1.0 - dist / denom)


def count_accuracy(actual: int, expected_min: int, expected_max: int) -> float:
    if expected_min <= actual <= expected_max:
        return 1.0
    if actual < expected_min:
        return actual / expected_min if expected_min else 0.0
    overflow = actual - expected_max
    return max(0.0, 1.0 - overflow / max(expected_max, 1))
