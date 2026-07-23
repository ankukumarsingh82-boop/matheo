"""Shared channel-vs-content fidelity policy for OCR, extract, and guards.

Channel errors = lookalike misreads of the same ink mark (clean).
Content errors = distinct mathematical choices the student wrote (preserve).
"""

from __future__ import annotations

# Interpolate into OCR / extract prompts. Examples illustrate classes; not exhaustive.
FIDELITY_POLICY_PROMPT = """
CHANNEL vs CONTENT FIDELITY (critical — apply this classifier everywhere):

Decision test:
- CHANNEL error (CLEAN): same intended ink mark, misread into a lookalike token
  (homoglyph / OCR confusion / encoding). A human looking at the page would say
  "same mark, wrong reading."
- CONTENT error (PRESERVE): student wrote a different mathematical choice. A human
  would say "they wrote something else." Includes operators, relations, distinct
  variables, wrong rewrites, and mid-solution transitions.

Channel examples (illustrative, not a closed list) — repair these:
- log misread as 1og, Iog, 10g, l0g
- q vs a, l vs 1, 0 vs O, π vs 2, 5 vs S, 8 vs B when handwriting is confusable

Content examples (illustrative, not a closed list) — NEVER clean or homogenize:
- + vs − (e.g. a+bx vs a−bx)
- = vs ≠, < vs >
- sin vs cos when both are clearly written
- x vs y or other clearly distinct variables
- wrong algebraic rewrites (e.g. log(A/B) expanded with the wrong sign)
- mid-solution transitions: earlier line correct, later line wrong — keep BOTH forms

Rules:
1. Transition rule: if both members of an oppositional pair appear in the same
   attempt, keep both line-locally. Do NOT rewrite earlier lines to match later ones.
2. Stem rule: stems may disambiguate only CHANNEL ambiguity on the SAME restatement
   line ("Given", "If …"). Never rewrite working steps to match the stem. Never force
   later content to match the stem because earlier lines agreed with it.
3. Uncertainty rule: if unsure channel vs content, keep the OCR literal and lower
   confidence. Do not "fix" toward the question paper or toward a majority count.
4. Frequency rule: token counts alone must NEVER choose a content form. Majority
   vote is not a reason to homogenize oppositional tokens across the block.
5. Forbidden: homogenizing oppositional tokens across lines; flipping content signs
   or operators to match the question; inventing narrative not on the page.
""".strip()
