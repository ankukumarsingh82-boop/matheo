"""Shared prompts aligned with AmitSirWork corrector-service."""

OCR_PROMPT = """Convert this math image or PDF into clean text and LaTeX, like a Mathpix OCR result.
Preserve all equations, symbols, line breaks, question labels, diagram captions, and all visible student work.
Return only JSON with keys: text, latex, confidence.
Use LaTeX delimiters \\( ... \\) for inline math and \\[ ... \\] for display math.
confidence must be a number from 0 to 1, or null if uncertain.

Symbol rules (critical):
- Greek letters must use LaTeX: π → \\(\\pi\\), θ → \\(\\theta\\), α → \\(\\alpha\\), β → \\(\\beta\\).
- Never substitute a Latin letter for a Greek symbol (π is NOT "n" or bare "pi").
- Preserve question numbers and sub-parts exactly (11, 11(a), Q3(ii), etc.).
- Use \\frac{a}{b}, \\sqrt{x}, and matrix environments for fractions, roots, and matrices.
- MCQ options: put each option in its own \\( ... \\) span separated by \\qquad; never wrap all options in one delimiter block.
- Every \\text{...} must have balanced braces; never emit \\text{a} } with a stray closing brace.
- Nested exponents: preserve superscripts (e.g. x^{n} inside e^{x^{n}}); never replace a superscript with a slash.
- Logarithms: preserve log and ln exactly; never misread log as 1og or 10g.
- Roots: always \\sqrt{expression}, never omit the radical when visible in the source.
- Fractions: always \\frac{numerator}{denominator}; preserve numerator/denominator orientation."""

ANSWER_SHEET_OCR_PROMPT = """Convert this CBSE maths **student answer sheet** image or PDF into clean text and LaTeX.
Focus on student handwriting, ticks, circles, underlines, and all visible working.
Return only JSON with keys: text, latex, confidence.
Use LaTeX delimiters \\( ... \\) for inline math and \\[ ... \\] for display math.
confidence must be a number from 0 to 1; use values below 0.8 when handwriting is ambiguous.

Symbol rules (critical):
- Greek letters: π → \\(\\pi\\), θ → \\(\\theta\\). Never read π as digit 2 or letter n.
- Distinguish digit 1 vs letter l, 0 vs O, and especially 2 vs π (curved pi symbol).
- For MCQs: if an option is circled, ticked, or underlined, output a line like SELECTED: B (or the option letter).
- Preserve question numbers exactly (11, 11(a), Q3(ii), etc.).
- Use \\frac{a}{b}, \\sqrt{x} for fractions and roots.
- Preserve all student working lines in order; do not omit intermediate steps.
- Never put \\\\ immediately before \\) or \\]; each \\(...\\) block must be valid KaTeX.
- Use \\log x or \\ln x — never \\log \\x.
- Plain English labels (S.B.S, D.B.S, proved) should use \\text{...} with balanced braces.
- Preserve leading minus signs (e.g. -3a, -tan t) and all superscripts (e.g. cos^{{2}} t, x^{{2}}) exactly as written.
- Logarithms: preserve log and ln exactly (log x, ln y, log both sides). Never read log as 1og/10g and never drop lines like "taking log on both sides".
- Nested exponents: preserve superscripts; never replace a superscript with a slash."""

QUESTION_EXTRACT_PROMPT = """Split this OCR text from a CBSE maths question paper into every distinct question.

LaTeX formatting rules:
- Preserve mathematical notation using LaTeX where possible.
- Use \\( ... \\) for inline math and \\[ ... \\] for display math.
- Do not use raw $...$ or $$...$$ delimiters.
- Use valid KaTeX-compatible syntax.
- MCQ options: put each option in its own \\( ... \\) span separated by \\qquad; never wrap all options in one delimiter block.
- Every \\text{{...}} must have balanced braces; never emit \\text{{a}} }} with a stray closing brace.
- Keep JSON valid.

Return JSON only:
{{
  "items": [
    {{
      "questionNumber": "1",
      "questionLabel": "Q1",
      "question": "full problem statement",
      "passage": null,
      "confidence": 0.9
    }}
  ]
}}

Rules:
- One item per distinct numbered/lettered question (1), 2), Q1, a), b), etc.).
- Preserve reading order.
- Copy question text verbatim from OCR; do not paraphrase or simplify math.
- If OCR duplicates plain text and LaTeX, keep the LaTeX-delimited version only.
- Greek symbols: use \\pi not bare n or pi (e.g. sin π → \\(\\sin\\pi\\), never sin n).
- Nested exponents: preserve superscripts exactly (e.g. e^{{x^{{n}}}} not e^{{x/n}}).
- Roots: use \\sqrt{{expression}} not a bare radicand when a radical is shown.
- Fractions: use \\frac{{numerator}}{{denominator}}; preserve orientation.
- Do not include answer lines or solution hints — questions only.
- Do not merge unrelated sub-questions.
- Do not include file names or "File 1" labels in question text.
- Do NOT create items for exam headers: school name, address, mobile number, "m.m" / max marks, or test title blocks (e.g. "INNOVATION MATHEMATICS", "Test (Differentiation)").
- The first item must be the first actual math question (usually numbered 1. on the paper).

Case Study / passage-based questions (when present):
- The introductory passage is NOT a question. Do NOT create an item for the passage alone.
- Put ALL text before the first sub-part in the "passage" field: scenario paragraph AND directive lines (e.g. "Based on the above, answer the following").
- Each sub-part item must have only the sub-question in "question", not the passage.
- Preserve sub-part labels exactly: (i), (ii), (a), (b), etc.
- Never leave "passage" null when a case-study block exists in the OCR.

OCR text:
{question_paper_ocr}"""

VALIDATION_PROMPT = """Given OCR text and extracted questions JSON, return corrected JSON.

For each item:
- Verify question text appears in the OCR (allow LaTeX delimiter normalization).
- Fix obvious LaTeX typos when the correct form is visible in OCR.
- Mark items with hallucinated content as confidence=0.3 and add validationIssues entries.
- Do NOT add questions not present in OCR.
- Preserve originalQuestionNumber, passage, and sub-part labels.

Return JSON only:
{{
  "items": [
    {{
      "questionNumber": "1",
      "originalQuestionNumber": "1",
      "questionLabel": "Q1",
      "question": "full problem statement",
      "passage": null,
      "confidence": 0.9,
      "validationIssues": []
    }}
  ]
}}

OCR text:
{question_paper_ocr}

Extracted questions:
{extracted_json}"""
