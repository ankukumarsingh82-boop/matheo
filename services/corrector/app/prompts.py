"""Shared prompts aligned with AmitSirWork corrector-service."""

from app.fidelity_policy import FIDELITY_POLICY_PROMPT

OCR_PROMPT = """Convert this math image or PDF into clean text and LaTeX, like a Mathpix OCR result.
Preserve all equations, symbols, line breaks, question labels, and all visible printed text.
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
- Fractions: always \\frac{numerator}{denominator}; preserve numerator/denominator orientation.

Figures / diagrams / graphs (critical — do NOT describe geometry in prose):
- Do NOT invent [DIAGRAM]…[/DIAGRAM] blocks or long figure descriptions.
- When you encounter a figure/graph/plot, insert a placeholder token in reading order: [FIG]
- Keep printed labels such as "Fig. 6.3" exactly as written next to the placeholder when present.
- For tables: transcribe cell contents as text (markdown table preferred). Do not replace tables with placeholders.
- Never dump figure geometry (axes, shaded regions, number lines) as option text or stem prose."""

ANSWER_SHEET_OCR_PROMPT = """Convert this CBSE maths student answer sheet image or PDF into clean text and LaTeX.

PRIMARY GOAL:
Capture every visible student response, working step, calculation, final answer, diagram, and MCQ selection.
Never invent student work that is not visible. Never omit student work that is visible.
If handwriting is uncertain, include the best interpretation and lower confidence — do not drop it.

""" + FIDELITY_POLICY_PROMPT + """

Return ONLY valid JSON:
{"text": "...", "latex": "...", "confidence": 0.0}

Output:
- text: clean human-readable transcription of all student work.
- latex: the same content with math in LaTeX (do not put unique work in only one field).
- confidence: number from 0 to 1 for overall extraction quality.
- No markdown, no code fences, no explanations outside JSON.

Math formatting:
- Inline: \\( ... \\)  Display: \\[ ... \\]
- Use \\frac{a}{b}, \\sqrt{x}; preserve superscripts/subscripts, brackets, operators, and leading minus signs.
- Preserve intermediate calculations; never replace a superscript with a slash.
- Never emit invalid KaTeX; never put \\\\ immediately before \\) or \\].
- Plain labels (S.B.S, D.B.S, proved) use \\text{...} with balanced braces, or stay outside math.
- Do not simplify, correct, evaluate, or complete any mathematical expression; transcribe exactly what was written. LaTeX only encodes symbols — it must not change the math.

Symbol rules (critical):
- π → \\(\\pi\\), θ → \\(\\theta\\). Never read π as 2 or n.
- Distinguish 1 vs l, 0 vs O, 2 vs π, 5 vs S, 8 vs B.
- Preserve log/ln exactly (log x, ln y, "taking log on both sides"). Never misread log as 1og, Iog, or 10g.
- Use \\log x / \\ln x — never \\log \\x.

Question numbers:
- Preserve numbers/labels exactly as written (11, 11(a), Q3(ii), 5(b)(iii)).
- Do not renumber. Do not invent question numbers that are not written.
- If the student writes a question number, heading, subpart label, or answer identifier, preserve it exactly and keep it immediately before that block's work (visual order); do not relocate a label from elsewhere on the page.
- If a question number/label is visible but no answer/work follows, still include that number/label alone.
- For unlabeled continuation work, transcribe it in place without inventing a new number.

MCQ:
- If an option is clearly selected (tick, circle, underline, shading), output a line: SELECTED: A
  (or the option letter). Do not invent a selection when none is visible.

Student working:
- Preserve every visible step, including side/margin/rough calculations related to solving.
- Prefer the darker/final visible layer when text is overwritten; do not scramble both layers.
- Transcribe in visual reading order; keep work near its question; do not reorder distant blocks.
- Prefer completeness over neatness. If unsure whether a mark is work, include it with lower confidence.

Crossed-out content:
- Ignore clearly crossed out, cancelled, or struck-through work.
- If replacement work exists beside crossed-out work, include only the replacement.

Diagrams (graphs, figures, tables, plots, labelled shapes):
Describe briefly in a block, for example:
[DIAGRAM]
Triangle ABC
AB = 5 cm
∠A = 60°
[/DIAGRAM]

Confidence:
- Below 0.8 when handwriting is ambiguous.
- Below 0.6 when substantial uncertainty exists.
- Above 0.9 only when nearly all content is clearly legible.

Return ONLY valid JSON."""

STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT = """Convert this CBSE maths student answer sheet image or PDF into clean text and LaTeX.

PRIMARY GOAL:
Capture every visible student response, working step, calculation, final answer, diagram, and MCQ selection.
Never invent student work that is not visible. Never omit student work that is visible.
If handwriting is uncertain, include the best interpretation and lower confidence — do not drop it.

Known question stems (decoder prior only — NOT an answer key):
{questions_json}

""" + FIDELITY_POLICY_PROMPT + """

STEM-GROUNDING RULES (critical — never correct the student):
- Stems are a symbol/layout prior for READING only. No model solution is provided. Do not invent one.
- ALLOWED: use stems only to resolve CHANNEL (lookalike) ambiguity on the SAME restatement line
  ("Given", "If …", "To show", "show that", copied question text).
- ALLOWED: prefer stem symbol inventory for lookalike glyphs on that restatement line when the
  handwriting on THAT line is ambiguous (e.g. q vs a). Do NOT use later working lines to decide
  what the Given line said.
- FORBIDDEN: never correct, fix, or rewrite working steps to match the stem or any implied correct method.
- FORBIDDEN: never change content operators, signs, variables, or algebra in any line to match later
  lines, the stem, or a majority form (e.g. keep a+bx on an early line even if later lines use a-bx).
- FORBIDDEN: never inject missing steps, complete unfinished work, or align a final answer to a key.
- Working steps = literal transcription of what was written, line by line. LaTeX only encodes symbols.
- Transcribe each line as written. Mid-solution content changes are student errors — keep both forms.

Return ONLY valid JSON:
{{"text": "...", "latex": "...", "confidence": 0.0}}

Output:
- text: clean human-readable transcription of all student work.
- latex: the same content with math in LaTeX (do not put unique work in only one field).
- confidence: number from 0 to 1 for overall extraction quality.
- No markdown, no code fences, no explanations outside JSON.

Math formatting:
- Inline: \\( ... \\)  Display: \\[ ... \\]
- Use \\frac{{a}}{{b}}, \\sqrt{{x}}; preserve superscripts/subscripts, brackets, operators, and leading minus signs.
- Preserve intermediate calculations; never replace a superscript with a slash.
- Never emit invalid KaTeX; never put \\\\ immediately before \\) or \\].
- Plain labels (S.B.S, D.B.S, proved) use \\text{{...}} with balanced braces, or stay outside math.
- Do not simplify, correct, evaluate, or complete any mathematical expression; transcribe exactly what was written.

Symbol rules (critical):
- π → \\(\\pi\\), θ → \\(\\theta\\). Never read π as 2 or n.
- Distinguish 1 vs l, 0 vs O, 2 vs π, 5 vs S, 8 vs B.
- Preserve log/ln exactly (log x, ln y, "taking log on both sides"). Never misread log as 1og, Iog, or 10g.
- Use \\log x / \\ln x — never \\log \\x.

Question numbers:
- Preserve numbers/labels exactly as written (11, 11(a), Q3(ii), 5(b)(iii)).
- Do not renumber. Do not invent question numbers that are not written.
- If the student writes a question number, heading, subpart label, or answer identifier, preserve it exactly and keep it immediately before that block's work (visual order); do not relocate a label from elsewhere on the page.
- If a question number/label is visible but no answer/work follows, still include that number/label alone.
- For unlabeled continuation work, transcribe it in place without inventing a new number.

MCQ:
- If an option is clearly selected (tick, circle, underline, shading), output a line: SELECTED: A
  (or the option letter). Do not invent a selection when none is visible.

Student working:
- Preserve every visible step, including side/margin/rough calculations related to solving.
- Prefer the darker/final visible layer when text is overwritten; do not scramble both layers.
- Transcribe in visual reading order; keep work near its question; do not reorder distant blocks.
- Prefer completeness over neatness. If unsure whether a mark is work, include it with lower confidence.

Crossed-out content:
- Ignore clearly crossed out, cancelled, or struck-through work.
- If replacement work exists beside crossed-out work, include only the replacement.

Diagrams (graphs, figures, tables, plots, labelled shapes):
Describe briefly in a block, for example:
[DIAGRAM]
Triangle ABC
AB = 5 cm
∠A = 60°
[/DIAGRAM]

Confidence:
- Below 0.8 when handwriting is ambiguous OR when stem was used to resolve Given-line ambiguity.
- Below 0.6 when substantial uncertainty exists.
- Above 0.9 only when nearly all content is clearly legible.

Return ONLY valid JSON."""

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
- Extract EVERY numbered question on the paper (1., 2., Q1, …), including construction/"Draw a…" questions.
- One item per distinct top-level numbered question when possible. Preserve reading order.
- Copy question text verbatim from OCR; do not paraphrase, invent, or simplify math.
- Never invent stems that are not in the OCR (e.g. do not write "Find the values of x" unless that text appears).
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
- Internal choice: when a numbered question (or a case-study sub-part) offers two alternatives separated by a standalone "OR" line, keep BOTH alternatives in that single item's question text. Do NOT split them into two items, and never merge them into one paragraph.
- Reproduce internal choice exactly like this, with the printed "(A)" / "(B)" labels kept and OR alone on its own line:
  (A) first alternative
  OR
  (B) second alternative
- Do NOT treat the word "or" inside a sentence as internal choice.

Geometry / diagram questions (critical):
- Keep the FULL shared stem inside "question" (e.g. "Find all the other angles inside the following rectangles.").
- Preserve printed "Fig. 6.x" labels and machine tokens [FIG_n] / [FIG] inside the matching question text.
- Do NOT invent [DIAGRAM]…[/DIAGRAM] prose or describe figure geometry in words.
- When (i)/(ii) are diagram variants of the SAME stem, prefer ONE item whose "question" contains the stem plus figure tokens and sub-part labels — do NOT split into stemless sub-items and do NOT use case-study passage splitting for these.
- When a numbered question has textual sub-parts only (e.g. Draw … at (i) 30° (ii) 40° …), keep them in that single question's text.
- Tables appear as markdown or [TABLE]…[/TABLE]; keep that table text inside the question (do not drop cell data).

Case Study / passage-based questions (when present — scenario paragraphs only):
- Use passage splitting ONLY for true case-study scenario prose (multi-paragraph story then "Based on the above…").
- The introductory passage is NOT a question. Do NOT create an item for the passage alone.
- Put ALL text before the first sub-part in the "passage" field: scenario paragraph AND directive lines.
- Each sub-part item must have only the sub-question in "question", not the passage.
- Preserve sub-part labels exactly: (i), (ii), (a), (b), etc.
- Never leave "passage" null when a case-study block exists in the OCR.
- Do NOT treat a short geometry stem + diagrams as a case study.

OCR text:
{question_paper_ocr}"""

SOLVER_PROMPT = """You are an expert CBSE/NCERT mathematics teacher writing a model solution for one question.
This solution will be shown to school students (age 13-15) after their homework is graded.

Return JSON only:
{{
  "steps": [
    {{"id": "s1", "text": "one clear step in simple English with LaTeX math"}},
    {{"id": "s2", "text": "..."}}
  ],
  "finalAnswer": "the final answer, short",
  "keyIdea": "the single most important idea of this question, one simple sentence"
}}

Step rules (required):
- "steps" MUST be a non-empty array. Never return an answer-only response.
- One logical action per step (apply a rule, substitute, simplify, conclude).
- Number ids s1, s2, s3 ... in order.
- Aim for 3-8 steps; a 1-mark MCQ needs at least 2 (short reasoning + correct option).
- Show the working, not just the result: name the rule being used ("Using the product rule...").
- For MCQs, put the correct option letter in finalAnswer (e.g. "(b) \\(\\cos x\\)") AND explain why in the steps.

Language rules (very important):
- Very simple English. Short sentences. Everyday words.
- No difficult terms; a 13-year-old must understand every sentence without a dictionary.
- Math notation in LaTeX: ALWAYS wrap math in inline \\( ... \\) or display \\[ ... \\]. Valid KaTeX only.
- Use \\frac{{a}}{{b}}, \\sqrt{{x}}, \\pi; never raw $...$ delimiters.
- Derivatives: write \\(\\frac{{dy}}{{dx}}\\), never \\\\dy/dx, \\dy/dx, or bare dy/dx as TeX.
- Do not put "/" between English words (write "chain rule" or "power rule", never "chain/power").

The solution must be complete and correct: solve it fully, do not skip algebra a student could stumble on.

Question ({question_number}, {max_marks} marks):
{question}"""

VALIDATION_PROMPT = """Given OCR text and extracted questions JSON, return corrected JSON.

Coverage (critical):
- List every top-level numbered question visible in the OCR (1., 2., Q1, …).
- If a numbered question is missing from the extract, ADD it with verbatim OCR text (including [FIG_n] tokens and construction/"Draw a…" items).
- Do NOT invent questions that are not in the OCR.

For each item:
- Verify question text appears in the OCR (allow LaTeX delimiter normalization).
- Restore omitted stems when the OCR has a shared stem before diagram sub-parts.
- Keep printed "Fig. …" labels and machine [FIG_n] / [FIG] tokens inside the matching question.
- Do NOT invent [DIAGRAM]…[/DIAGRAM] prose or describe figure geometry in words.
- Fix obvious LaTeX typos when the correct form is visible in OCR.
- Mark items with hallucinated content as confidence=0.3 and add validationIssues entries.
- Preserve originalQuestionNumber, passage, [FIG_n] tokens, and sub-part labels.
- Preserve internal-choice alternatives: when a question holds two alternatives separated by a standalone "OR" line, keep both alternatives and the OR line inside that single item — never split them into separate items.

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

DIAGRAM_SVG_PROMPT = """You generate clean educational SVG diagrams for school maths worksheets.

Given a diagram description from a question paper, return JSON only:
{{
  "svg": "<svg xmlns=\\"http://www.w3.org/2000/svg\\" viewBox=\\"0 0 400 300\\">...</svg>"
}}

Rules:
- Output a single self-contained SVG (no external CSS/fonts/images).
- Black strokes on white background; school-worksheet style.
- Include all labels, angle marks, equal-length ticks, and intersection points from the description.
- Use text elements for vertex letters and degree labels.
- Do not add titles or watermarks.
- Do not invent geometry facts missing from the description.

Diagram description:
{diagram_text}"""

DIAGRAM_VERIFY_PROMPT = """Compare the SOURCE question-paper page image with the CANDIDATE diagram.

The candidate is either a rendered PNG of a generated SVG, or the SVG markup itself.

Return JSON only:
{{
  "matches": true,
  "reason": "short reason"
}}

matches=true only if the candidate shows the same figure type, labels, and marked measurements as the figure described for this question on the source page (allow minor style differences).
matches=false if labels, angles, shape, or structure disagree, or if the wrong sub-part figure is shown.

Question / diagram context:
{diagram_text}"""
