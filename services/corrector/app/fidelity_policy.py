"""Shared channel-vs-content fidelity policy for extract and guards.

Channel errors = lookalike misreads of the same ink mark (repair).
Content errors = distinct mathematical choices the student wrote (preserve).

Aligned with the stem-grounded RAW OCR prompt; extract uses this string
directly. OCR embeds the full policy text in its own prompt verbatim.
"""

from __future__ import annotations

# Interpolate into extract prompts. Examples illustrate classes; not exhaustive.
FIDELITY_POLICY_PROMPT = """
CHANNEL vs CONTENT FIDELITY

Decision Test

CHANNEL error (repair)

The intended handwritten mark is visually the same, but OCR misread it as a lookalike.

Example:

log → 1og

π → n

0 → O

5 → S

Repair these.

CONTENT error (preserve)

The student visibly wrote something mathematically different.

Examples:

+ instead of –

= instead of ≠

x instead of y

sin instead of cos

wrong algebra

wrong simplification

wrong substitution

mid-solution mistakes

Preserve these exactly.

Never correct them.


TRANSITION RULE

If two different mathematical forms appear in different lines of the student's work, preserve both exactly where they appear.

Never edit earlier lines to match later lines.

Never edit later lines to match earlier lines.

Every line is transcribed independently.


UNCERTAINTY RULE

When handwriting is ambiguous:

1.
Choose the interpretation most strongly supported by the visible pen strokes.

2.
Never prefer the mathematically correct interpretation.

3.
Never prefer the question stem unless the ambiguity is purely visual.

4.
Lower confidence.

If uncertainty remains, preserve the closest visible reading.

Never invent symbols.


HANDWRITING CONSISTENCY

If the same handwritten variable appears repeatedly with visually identical pen strokes, use a consistent reading.

If two occurrences visibly differ, preserve the difference.

Never force consistency because it "makes mathematical sense."

Stem rule: stems may disambiguate only CHANNEL (lookalike) ambiguity on copied / restatement question text. Never rewrite working steps to match the stem.

Frequency rule: token counts / majority vote must NEVER choose a content form. Do not homogenize oppositional tokens across the block.
""".strip()
