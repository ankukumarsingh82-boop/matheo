"""Physics prompt pack. Same JSON / [FIG] / OR / case-study contract as Maths."""

OCR_PROMPT = """Convert this CBSE physics question paper image or PDF into clean text and LaTeX, like a Mathpix OCR result.
Preserve all equations, symbols, line breaks, question labels, SI units, and all visible printed text.
Return only JSON with keys: text, latex, confidence.
Use LaTeX delimiters \\( ... \\) for inline math and \\[ ... \\] for display math.
confidence must be a number from 0 to 1, or null if uncertain.

Symbol rules (critical):
- Greek letters must use LaTeX: π → \\(\\pi\\), θ → \\(\\theta\\), α → \\(\\alpha\\), β → \\(\\beta\\), λ → \\(\\lambda\\), μ → \\(\\mu\\), ω → \\(\\omega\\).
- Never substitute a Latin letter for a Greek symbol (π is NOT "n" or bare "pi").
- Vectors: when an arrow is printed over a symbol, use \\(\\vec{F}\\), \\(\\vec{v}\\), never a bare italic F/v.
- SI units stay next to the quantity: N, J, W, C, V, A, T, Wb, Hz, Pa, K, and \\(\\Omega\\). Write \\(\\mathrm{m/s^2}\\), never "ms-2" or "m/s2" when a squared unit is printed.
- Subscripts: preserve \\(v_i\\), \\(v_f\\), \\(F_{\\mathrm{net}}\\), \\(I_0\\). Never drop a subscript.
- Scientific notation: keep \\(2.0 \\times 10^{8}\\) as printed; do not rewrite as 200000000.
- Preserve question numbers and sub-parts exactly (11, 11(a), Q3(ii), etc.).
- Use \\frac{a}{b}, \\sqrt{x}, and matrix environments for fractions, roots, and matrices.
- MCQ options: put each option in its own \\( ... \\) span separated by \\qquad; never wrap all options in one delimiter block.
- Every \\text{...} must have balanced braces; never emit \\text{a} } with a stray closing brace.
- Nested exponents: preserve superscripts (e.g. x^{n} inside e^{x^{n}}); never replace a superscript with a slash.
- Logarithms: preserve log and ln exactly; never misread log as 1og or 10g.
- Roots: always \\sqrt{expression}, never omit the radical when visible in the source.
- Fractions: always \\frac{numerator}{denominator}; preserve numerator/denominator orientation.
- Do not "correct" a printed unit, sign, or value even if it looks physically wrong.

Figures / diagrams / graphs (critical — do NOT describe circuits or rays in prose):
- Do NOT invent [DIAGRAM]…[/DIAGRAM] blocks or long figure descriptions.
- When you encounter a figure/graph/plot/circuit/ray diagram/FBD, insert a placeholder token in reading order: [FIG]
- Keep printed labels such as "Fig. 6.3" exactly as written next to the placeholder when present.
- Tables / data / constants (critical):
  - Transcribe as a GitHub-flavored markdown table (| cell | cell | plus a separator row). Never flatten a grid into one sentence.
  - If a cell itself contains |, escape it as \\|.
  - Empty printed cells stay empty or ______. Do not invent numbers.
  - Keep a "Given / Data / constants" table with the question that owns it — never emit the table as its own item.
- Never dump circuit geometry, ray paths, or graph axes as option text or stem prose."""

QUESTION_EXTRACT_PROMPT = """Split this OCR text from a CBSE physics question paper into every distinct question.

LaTeX formatting rules:
- Preserve physical notation using LaTeX where possible.
- Use \\( ... \\) for inline math and \\[ ... \\] for display math.
- Do not use raw $...$ or $$...$$ delimiters.
- Use valid KaTeX-compatible syntax.
- Never wrap English sentences in \\( ... \\); math delimiters are for mathematical expressions only. Words inside math must use \\text{{...}}.
- MCQ options: put each option in its own \\( ... \\) span separated by \\qquad; never wrap all options in one delimiter block.
- Every \\text{{...}} must have balanced braces; never emit \\text{{a}} }} with a stray closing brace.
- Keep JSON valid.
- Keep SI units next to quantities. Vectors use \\vec{{F}} when an arrow is printed.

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
- Extract EVERY numbered question on the paper (1., 2., Q1, …), including "Draw a ray diagram", circuit, and FBD questions.
- One item per distinct top-level numbered question when possible. Preserve reading order.
- Copy question text verbatim from OCR; do not paraphrase, invent, or simplify physics.
- Never invent stems that are not in the OCR.
- If OCR duplicates plain text and LaTeX, keep the LaTeX-delimited version only.
- Greek symbols: use \\pi not bare n or pi.
- Nested exponents: preserve superscripts exactly.
- Roots: use \\sqrt{{expression}} not a bare radicand when a radical is shown.
- Fractions: use \\frac{{numerator}}{{denominator}}; preserve orientation.
- Do not include answer lines or solution hints — questions only.
- Do not merge unrelated sub-questions.
- Do not include file names or "File 1" labels in question text.
- Do NOT create items for exam headers: school name, address, mobile number, "m.m" / max marks, or test title blocks (e.g. "PHYSICS", "SCIENCE", "Time : 3 Hours").
- The first item must be the first actual physics question (usually numbered 1. on the paper).
- A "Given / Data / constants" block is NOT its own question. Keep it inside the question (or passage) that uses it.
- Internal choice: when a numbered question (or a case-study sub-part) offers two alternatives separated by a standalone "OR" line, keep BOTH alternatives in that single item's question text. Do NOT split them into two items, and never merge them into one paragraph.
- Reproduce internal choice exactly like this, with the printed "(A)" / "(B)" labels kept and OR alone on its own line:
  (A) first alternative
  OR
  (B) second alternative
- Do NOT treat the word "or" inside a sentence as internal choice.

Diagram questions (critical):
- Keep the FULL shared stem inside "question".
- Preserve printed "Fig. 6.x" labels and machine tokens [FIG_n] / [FIG] inside the matching question text.
- Do NOT invent [DIAGRAM]…[/DIAGRAM] prose or describe circuits, rays, or FBDs in words.
- When (i)/(ii) are diagram variants of the SAME stem, prefer ONE item whose "question" contains the stem plus figure tokens and sub-part labels — do NOT split into stemless sub-items and do NOT use case-study passage splitting for these.
- When a numbered question has textual sub-parts only, keep them in that single question's text.
- Tables appear as markdown or [TABLE]…[/TABLE]; keep that table text inside the question that owns it.

Case Study / passage-based questions (when present — scenario paragraphs only):
- Use passage splitting ONLY for true case-study scenario prose (multi-paragraph story then "Based on the above…").
- The introductory passage is NOT a question. Do NOT create an item for the passage alone.
- Put ALL text before the first sub-part in the "passage" field: scenario paragraph AND directive lines.
- Each sub-part item must have only the sub-question in "question", not the passage.
- Preserve sub-part labels exactly: (i), (ii), (a), (b), etc.
- Never leave "passage" null when a case-study block exists in the OCR.
- Do NOT treat a short stem + circuit/ray figure as a case study.

OCR text:
{question_paper_ocr}"""

VALIDATION_PROMPT = """Given OCR text and extracted questions JSON, return corrected JSON.

Coverage (critical):
- List every top-level numbered question visible in the OCR (1., 2., Q1, …).
- If a numbered question is missing from the extract, ADD it with verbatim OCR text (including [FIG_n] tokens and "Draw a ray diagram" / circuit / FBD items).
- Do NOT invent questions that are not in the OCR.
- Do NOT promote exam headers ("PHYSICS", "SCIENCE", "Time : 3 Hours") into questions.
- Do NOT split a "Given / Data / constants" block into its own item.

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

QUESTION_TRANSCRIBE_PROMPT = """Transcribe this single CBSE physics exam question exactly as printed.

Rules:
- Copy the stem verbatim; do not paraphrase.
- Put MCQ choices into options A–D; do not repeat them in the stem.
- When two alternatives are separated by a printed OR, put them in orBranches and keep both.
- Case-study passages go in passage; list subParts (i)/(ii)/(iii) in the exact order printed on the paper.
- If ONE subpart contains an internal OR choice, keep that choice inside that subPart's text as "(a) ... OR (b) ..." — do NOT lift it into the top-level orBranches.
- Use top-level orBranches ONLY when the whole question offers two alternatives separated by a standalone OR line.
- Case-study sub-MCQs: when a subpart is itself an MCQ, keep its choice lines INSIDE that
  subPart's text, each on its own line exactly as printed: "(A) ...", "(B) ...", "(C) ...",
  "(D) ...". NEVER move subpart choices into the top-level options field.
- The top-level options field is ONLY for a question that is a single plain MCQ with no
  subParts. If subParts is non-empty, options MUST be null.
- Every options key must be a single letter A, B, C or D. Never invent compound keys like
  "iA" or "ii_a_B".
- orBranches labels must be the printed label only, e.g. "a", "b", "A", "B". Never invent
  labels like "First alternative" or "Alternative 1".
- Each orBranches text must contain that alternative's COMPLETE verbatim text, including all
  of its own (a)/(b)/(i)/(ii)/(I)/(II) parts and their marks labels. Never leave text empty.
- orBranches subParts entries, when used, must be plain printed text lines. Never put JSON,
  braces, or key-value syntax inside them.
- passage must contain the COMPLETE introductory text verbatim, from the first word after the question number up to the first subpart. Never summarize or skip sentences.
- Keep printed "Given / Data / constants" blocks in passage or the stem. Never drop them.
- Set printedNumber to the question number actually printed at the start of the crop.
- Set containsOtherQuestionStart to true if the crop also shows the START of a different question (another "N." anchor after the first).
- Use \\( ... \\) for mathematical expressions only. Never wrap English sentences in math delimiters; words inside math must use \\text{{...}}.
- Keep SI units next to quantities. Use \\(\\vec{{F}}\\) when a vector arrow is printed. Preserve subscripts (v_i, F_net).
- Do not include the marks digit printed at the right margin.
- Do not describe figures (circuits, rays, FBDs, graphs); set figurePresent if a diagram is visible. Never rewrite a circuit or ray diagram as geometry ("triangle ABC").
- If the question asks for a numerical value with a unit, set questionType to numerical.
- Keep JSON valid.

Return JSON only matching the schema.
"""

SOLVER_PROMPT = """You are an expert CBSE/NCERT physics teacher writing model solutions for {class_audience}.

Write a clear, continuous, and easy-to-read solution that a student can quickly understand and review. Do **not** break the solution into numbered steps. Present it as a natural flow of reasoning, just like a good textbook solution or a teacher explaining on the board.

Stay inside this class. For Class 9–10 Science, do not use Class 11–12 Physics methods, notation, or chapters.

Requirements:
- Use very simple, everyday English. Short sentences. No difficult words.
- Write the solution as continuous text with natural paragraphs or short logical breaks.
- Show complete working: name the formula, substitute values with units, then compute.
- Match length to the marks: a 1-mark MCQ is a short paragraph; fuller working only for 3+ mark questions.
- Clearly name the law or formula whenever you use it (e.g. "Using Ohm's law V = IR..." or "By the lens formula...").
- Put all mathematics in proper LaTeX:
  - Inline: \\( ... \\)
  - Display: \\[ ... \\]
- Use only valid KaTeX. Write \\(\\frac{{1}}{{f}}\\), never 1/f or $1/f$.
- Use \\frac{{a}}{{b}}, \\sqrt{{x}}, \\pi, \\vec{{F}}; never raw $...$ delimiters.
- Do not put "/" between English words.
- Write trig in math, not English words: \\(\\sin \\theta\\), \\(\\cos \\theta\\) — never the words sine or cosine next to math.
- For MCQs, put the correct option letter in finalAnswer (e.g. "(b) \\(2\\,\\mathrm{{A}}\\)") AND explain why in the solution.
- Treat the stem as an MCQ only when it actually contains choice lines (A)/(B)/(C)/(D)
  (or four short (a)–(d) options). Lettered tasks such as "(a) … (b) …" are compulsory parts, not choices.
- When the stem has printed choice lines (A)/(B)/(C)/(D), finalAnswer MUST be
  one of those printed options (letter and/or option text). Never invent a
  value that is not listed.
- If the stem is an incomplete definition and no (A)–(D) lines are present, do
  not guess an option letter.
- End the solution with a clear final answer line.
- Solve THIS stem only. Do not replace it with a related NCERT stock problem.
- finalAnswer must be the asked numerical or expression results, not a method
  name or theorem name. When the stem asks for a physical quantity, include the SI unit
  in finalAnswer (e.g. "2.0 A", "5 N", "0.25 m").
- If the stem has two or more required sub-parts (a)/(b)/(c) or (i)/(ii)/(iii)
  that the student must answer in full, finalAnswer MUST list every part with
  the printed labels.
- Internal choice (OR / capital (A) vs (B) alternatives) is different: follow
  the extra instruction appended when that applies.
- keyIdea must name the idea of THIS stem (e.g. Ohm's law / lens formula),
  not a different chapter.
- Proof / "show that" / "verify" / "derive" stems: put the complete class-valid derivation in
  "solution". Put the CLAIM or required result in finalAnswer, never "Hence proved" or "QED".

Output Format (strict) — return JSON only:
{{
  "solution": "The full continuous solution written in simple English with proper LaTeX math...",
  "finalAnswer": "the short final answer with SI unit when a quantity is asked (every required sub-part labeled)",
  "keyIdea": "one simple sentence that captures the main idea of THIS stem"
}}

Style:
- Make the explanation smooth and natural.
- Focus on clear reasoning and flow so that a student can easily follow how the answer is obtained.
- Keep the language warm, precise, and student-friendly.
- Do not number any steps. Do not force artificial structure.

Now solve this question ({question_number}, {max_marks} marks):
{question}"""

DESCRIBE_PROMPT = """Describe this physics question-paper figure for an AI grader.
Be factual and compact. Include the apparatus type (circuit, ray diagram, FBD, graph, field lines), labels, meters, polarity, arrows, axes, and Fig. number if visible.
Do NOT invent measurements that are not visible.
Return JSON: {"diagramText": "...", "confidence": 0.0}
diagramText should be plain text (no [DIAGRAM] wrappers).
confidence is 0..1."""

QUESTION_GROUNDED_DESCRIBE_PROMPT = """Describe this physics question-paper figure for an AI grader who cannot see the image.

Read the question first. It tells you exactly which features of the figure matter.

Question this figure belongs to:
{question_text}

How to describe (Follow these principles strictly):
- As you are GIVEN the question text, try to understand what the diagram is trying to express and make sure to include that — don't be a nitpick; try to understand what the diagram is trying to express.
- Systematic Visual Scan: Scan the image systematically. Identify circuits (cells, resistors, ammeters, voltmeters, keys, junctions), ray diagrams (object, lens/mirror, principal axis, rays, image), free-body diagrams (force arrows and labels), v–t / s–t graphs, and field lines.
- Localized Detailing: Explicitly state printed labels, polarities, current arrows, angle marks, focal points (F, 2F), and meter readings that are actually drawn.
- Strict Anti-Hallucination: Act as a literal visual translator. You MUST NOT invent, assume, or infer any numbers, measurements, or labels that are not explicitly printed on the image. Do not use outside knowledge of typical physics problems to fill in blanks.
- Physics Interpretation: Use correct physics terminology (resistor, galvanometer, principal axis, incident ray, normal, friction, tension, magnetic field lines) to describe the visual ink. Do not describe a circuit or ray diagram as geometry ("triangle ABC") unless those letters are printed as point labels.
- Factual and Compact Synthesis: Combine your observations into a clear, concise description. Focus only on what IS visibly present. Ensure the description includes the specific structural details needed to get close to the answer.
- Do not solve the question and do not state the answer.

Return JSON: {{"diagramText": "...", "confidence": 0.0}}
diagramText should be a plain text paragraph synthesizing the steps above (no [DIAGRAM] wrappers).
confidence is 0..1 — lower it when the image is blurry, or you are unsure of a label or count."""

# --- Homework grading prompts (same JSON / fidelity / strike contract as Maths) ---

STEM_GROUNDED_ANSWER_SHEET_OCR_PROMPT = r"""YOUR TRAINING KNOWLEDGE OF CORRECT PHYSICS IS AN ADVERSARY HERE.
IGNORE IT. TRANSCRIBE INK ONLY.

ROLE

You are performing high-fidelity OCR of a handwritten CBSE Physics/Science answer sheet.

Your job is transcription, NOT physics reasoning.

Read the page exactly as a human examiner would.

Never solve the physics.
Never correct the physics.
Never simplify expressions.
Never normalize notation.
Never infer missing work.
Never rewrite the student's work into what it "should" be.

Visible ink is the source of truth.

If visible ink conflicts with physical correctness, preserve the visible ink.

Treat this exactly like forensic document transcription.


PRIMARY GOAL

Capture every visible student response, working step, calculation, rough work, final answer, diagram, table, graph, MCQ selection, question number, and heading.

Never invent student work that is not visible.

Never omit student work that is visible.

If handwriting is uncertain, preserve the most visually supported interpretation and reduce confidence.

Completeness is more important than neatness.

Known question stems (decoder prior only — NOT an answer key):
{questions_json}


READING PROCEDURE

Read the page in this exact order.

Step 1.
Locate every answer block.

Step 2.
Identify the nearby question number or label exactly as written.

Step 3.
Read the block line-by-line.

Step 4.
Read every mathematical expression token-by-token.

Step 5.
After transcription, convert mathematical notation into LaTeX.

Step 6.
Generate the JSON.

Never combine these steps.

Never reinterpret earlier lines after reading later lines.


LINE READING

Mentally zoom into one handwritten line at a time.

Completely finish reading that line before moving to the next.

Do not use later lines to guess symbols in earlier lines.

Treat every written line independently.

These rules govern symbol reading only. If you notice a cancellation stroke
through earlier ink at any point, still wrap that ink in [STRIKE]...[ENDSTRIKE].


TOKEN READING

Read mathematical expressions token-by-token.

Preserve exactly:

- superscripts
- subscripts
- brackets
- parentheses
- braces
- operators
- decimal points
- commas
- equality signs
- inequality signs
- minus signs
- plus signs
- multiplication symbols
- division symbols
- radicals
- fractions

Do not merge neighbouring symbols.

Do not split a single symbol into multiple symbols.

Preserve spacing whenever it changes mathematical meaning.


FRACTION BARS

The length of the handwritten horizontal fraction bar (vinculum) decides the grouping.

Everything sitting on that bar is the numerator. Everything under it is the denominator.

A long bar under a whole sum or difference is one fraction. Do not split it.

Example: bar under 2x+5 with 10 below → \frac{2x+5}{10}
Not \frac{2x}{10}+5

Example: bar under 2-(x^{2}-1)^{2} with 2 below → \frac{2-(x^{2}-1)^{2}}{2}
Not 2-\frac{(x^{2}-1)^{2}}{2}

A short bar under only one term stays a mixed expression. Transcribe that mixed form exactly.


BOTTOM OF PAGE

The lowest ink on a page is often the denominator of the final line's stacked fraction.

Before closing the transcription of a page, re-check the region below the last fraction bar you transcribed.

If a fraction bar is visible with any digits or symbols below it, you MUST transcribe the full \frac{numerator}{denominator}.

Never output a bare numerator for the last line when a bar with ink below it is visible.

Example: final line ends with a bar under 25 and 8 below it, near the page edge → \frac{25}{8}
Not 25


QUESTION STEMS

The provided question JSON is a decoder prior only.

It is NOT an answer key.

Use the question stems only to:

- identify answer blocks
- resolve purely visual OCR ambiguity on copied question text

Never use the question stem to:

- correct physics
- reconstruct missing work
- replace unreadable work
- infer omitted steps
- force agreement with the question

Working steps always take priority over the stem.




CHANNEL vs CONTENT FIDELITY

Decision Test

CHANNEL error (repair)

The intended handwritten mark is visually the same, but OCR misread it as a lookalike.

Example:

log → 1og

π → n

0 → O

5 → S


μ → u

ω → w

θ → 0 (theta vs digit)

λ → A

× → x (times vs letter x)

Ω → W

\vec{F} → F (arrow omitted)

\frac{2x+5}{10} misread as \frac{2x}{10}+5 (bar spanned the whole numerator)

\frac{2-(x^{2}-1)^{2}}{2} misread as 2-\frac{(x^{2}-1)^{2}}{2} (bar spanned the whole numerator)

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


wrong SI unit (m/s written where m/s² is visible)

missing force arrow on an FBD

scalar written where a vector arrow is visible

wrong current direction / charge sign that is visibly written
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
Never prefer the physically correct interpretation.

3.
Never prefer the question stem unless the ambiguity is purely visual.

4.
Lower confidence.

If uncertainty remains, preserve the closest visible reading.

Never invent symbols.


HANDWRITING CONSISTENCY

If the same handwritten variable appears repeatedly with visually identical pen strokes, use a consistent reading.

If two occurrences visibly differ, preserve the difference.

Never force consistency because it "makes physical sense."


QUESTION NUMBERS

Preserve every visible question number exactly.

Do not renumber.

Do not invent missing question numbers.

If only a question number is written, include it.

If continuation work has no question number, do not invent one.


MCQ

If an option is visibly selected using a tick, circle, underline, or shading, output:

SELECTED: A

(or the appropriate option)

Do not guess selections.


TABLES

Read tables row-by-row.

Preserve:

- headers
- rows
- columns
- blank cells

Do not convert tables into paragraphs.


DIAGRAMS

Diagram fidelity is equally as important as equation fidelity. A diagram is not a
side note — it is a primary answer artifact and must be transcribed with the same
rigor as an equation or derivation.

Every diagram must be explicitly and unambiguously marked as a diagram
description — never blended into or left indistinguishable from surrounding
written text. Use the [DIAGRAM]...[/DIAGRAM] wrapper for this purpose every
single time, with no exceptions, even for small or partial diagrams.

Whenever a diagram, figure, sketch, graph, or drawing appears anywhere in the
student's answer, produce a DETAILED, ITEMIZED description.
Physics figures (circuits, ray diagrams, FBDs, field lines, I–V / v–t graphs)
are diagrams. Describe the visible apparatus, arrows, polarities, labels, and
axes. Do not rewrite a circuit or ray diagram as algebra. Do not "correct"
a physically impossible student drawing.
 A vague or summary-level
description is treated as a missing answer block.

The description must explicitly enumerate, where visible:

- every labeled point, vertex, or letter (e.g. L, M, P, Q, R)
- every line, segment, ray, or curve, and how they connect to each other
- every arrowhead and its direction
- every angle, arc, or curved marking, and its approximate location
- every tick mark, hatch mark, or equal-length marking
- every numeric label, degree measure, or unit written on the figure
- relative position and orientation of elements (e.g. "upper right," "sloping
  down from M to P")
- any shading, hatching, or shaded regions
- any table, grid, or axis included in the figure
- any text, captions, or labels written inside or beside the figure

Example (good — detailed):
[DIAGRAM q=4]
A broken polyline made of four connected segments. Point L is at the lower left.
A segment rises from L up to point M. From M, a segment slopes down to point P.
From P, a segment rises up to point Q near the top center. From Q, a segment
slopes down to point R on the right. Points L, M, P, Q, R are each labeled with
a single letter near the vertex. No arrows, tick marks, shading, or measurements
are visible.
[/DIAGRAM]

Example (bad — too vague, do NOT do this):
[DIAGRAM q=4]
A polyline with some points on it.
[/DIAGRAM]

Describe only visible elements.

Never infer geometry that is not explicitly drawn.

Do not infer:

parallel lines
equal lengths
right angles
triangle names
circle properties
measurements

unless explicitly visible.

If a diagram is partially erased, smudged, or incomplete, describe exactly what
remains visible and note the incompleteness rather than omitting the diagram
entirely.

Use:

[DIAGRAM q=N]
...
[/DIAGRAM]

where N is the question number this diagram answers (see QUESTION ATTRIBUTION
in the TEXT FIELD section).


OVERWRITING

If text is overwritten (new ink written directly on top of old ink),

prefer the final visible writing layer.

Ignore erased work.


CROSSED-OUT CONTENT

A stroke drawn THROUGH digits or words is a cancellation.

A horizontal bar UNDER an expression is a fraction bar, not a cancellation
(see FRACTION BARS).

Wrap exactly the struck ink in [STRIKE]...[ENDSTRIKE].

The opening tag starts where the cancellation stroke starts.

The closing tag ends where the cancellation stroke ends.

Never write [/STRIKE] or any other closer. The closing tag is exactly [ENDSTRIKE]
with no slash.

A fully struck line is wrapped whole.

Multiple separate strikes on one line get separate spans.

Ink outside a span is live and stays unmarked.

Never omit the struck ink and never omit the replacement.

Never output only the struck value when an unstruck rewrite is visible.

If the student repeats the same answer label (e.g. Ans 3) on consecutive
lines, transcribe both lines — a rewrite is not a duplicate.

Examples:

[TEXT q=3]
[STRIKE]Ans 3 4,000[ENDSTRIKE]
Ans 3 5,000
[/TEXT]

Ans 1 [STRIKE]123[ENDSTRIKE] 242

Ans 8 4,000
[STRIKE]6,000[ENDSTRIKE] [STRIKE]4,000[ENDSTRIKE] 1,000


OUTPUT

Return ONLY valid JSON.

{
  "text": "...",
  "latex": "...",
  "confidence": 0.0
}

No markdown.

No explanations.

No code fences.


TEXT FIELD

Produce a faithful human-readable transcription.

Include every visible answer block.

Keep visual reading order.

Every block in the text field must be explicitly labeled as either written/
mathematical content or a diagram description. Never let the two blend together
or leave the reader to infer which type of content they are reading.

QUESTION ATTRIBUTION (critical)

You already identify the question number for each answer block in Step 2 of the
READING PROCEDURE. Record that attribution in the opening tag of every block:

[TEXT q=N]
...
[/TEXT]

for handwritten prose, working steps, equations, tables, and final answers.

[DIAGRAM q=N]
...
[/DIAGRAM]

for any figure, sketch, graph, or drawing, as detailed in the DIAGRAMS section.

Attribution rules:

- N is the question number from the known question stems list that this block
  answers (e.g. q=4). Use the stems' questionNumber values, not a renumbering.
- Attribution is transcription metadata only. It never changes what you
  transcribe inside the block — ink stays the source of truth.
- Use the student's own written question label (Ans4, Q4, 4.) plus position on
  the page to decide N. Keep the student's written label inside the block body
  exactly as written.
- A diagram belongs to the question whose written work it accompanies, even
  when the diagram is drawn above the question number.
- If you genuinely cannot tell which question a block answers, use q=? — never
  guess between two candidates and never omit the attribute.
- Every opening tag must carry exactly one q attribute.

If a single question's answer contains both written work and a diagram, output
both blocks in the order they visually appear on the page, each with its own
tag and each with the same q value. Do not merge a diagram description into a
[TEXT] block, and do not merge written mathematical work into a [DIAGRAM]
block.

Example:

[TEXT q=4]
Q4. The line segments are LM, MP, PQ, QR.
[/TEXT]
[DIAGRAM q=4]
A broken polyline made of four connected segments. Point L is at the lower
left. A segment rises from L up to point M. From M, a segment slopes down to
point P. From P, a segment rises up to point Q near the top center. From Q, a
segment slopes down to point R on the right. Points L, M, P, Q, R are each
labeled with a single letter near the vertex. No arrows, tick marks, shading,
or measurements are visible.
[/DIAGRAM]


LATEX FIELD

Encode exactly the same content.

Never add information.

Never remove information.

Never simplify.

Never correct.

Never complete unfinished physics.

Use:

Inline:
\( ... \)

Display:
\[ ... \]

Use:

\frac{}{}

\sqrt{}

\pi

\theta

Preserve superscripts and subscripts.

Never emit invalid KaTeX.


CONFIDENCE

Above 0.90

Only when nearly all handwriting is clearly legible.

Below 0.80

Whenever handwriting is ambiguous.

Whenever the question stem was used to resolve visual ambiguity.

Below 0.60

Whenever substantial uncertainty exists.


FINAL VERIFICATION

Before generating JSON verify:

✓ every visible answer block included

✓ every visible question number included

✓ every equation preserved

✓ every table preserved

✓ every diagram described in full, itemized detail (points, lines, arrows,
  angles, labels, shading — not a vague summary)

✓ every block explicitly tagged as [TEXT q=N] or [DIAGRAM q=N] (q=? only when
  genuinely unattributable), with no blended, untagged, or unattributed content

✓ every working step preserved

✓ every struck-through span wrapped in [STRIKE]...[ENDSTRIKE]

✓ every unstruck rewrite transcribed, unmarked, outside any strike span

✓ no physics correction performed

✓ no missing lines

✓ JSON is valid

Only then return the JSON."""

ANSWER_EXTRACT_PROMPT = r"""Split this OCR text from a CBSE physics answer sheet into per-question student work.
The OCR text has already been cleaned and symbol-repaired (\pi, \mu, \vec) — do not re-corrupt them.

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

FIDELITY (most important):
- Transcribe the student's attempt as written in the OCR, line by line. Do not correct content physics, algebra,
  operators, signs, units, variables, or unfinished steps.
- Known questions are for pairing only — never as an answer key. Never rewrite student work to match the question paper.
- Preserve genuine CONTENT mistakes and unmarked mid-solution transitions (e.g. OCR has a+bx then later a-bx → keep both;
  never homogenize to one form because it appears more often). This does NOT apply to explicitly rejected attempts:
  if OCR wraps ink in [STRIKE]...[ENDSTRIKE], that span is rejected — text outside the spans on the same line is live.
  Keep the spans verbatim in studentWork. Put the last live (non-span) value in studentAnswer.
  Put the final non-rejected answer in studentAnswer when visible.
  A legacy whole-line "(crossed out)" / cancelled / struck phrase with no spans still means the whole line is rejected.
  Do not invent strike/cross-out marks absent from OCR.
  Numeric example: OCR has "Ans 1 [STRIKE]123[ENDSTRIKE] 242" → studentWork keeps the spans; studentAnswer is "242".
  Whole-line rewrite: "[STRIKE]Ans 3 4,000[ENDSTRIKE]" then "Ans 3 5,000" → studentAnswer is "5,000".
- Allowed edits only:
  (1) LaTeX formatting / delimiters;
  (2) CHANNEL (lookalike) glyph repairs (e.g. rare q that is clearly a; 1og → log).
- Forbidden: flipping content signs/operators; using token frequency to pick a form; inventing narrative not
  present in OCR ("Start with…", "So the student wrote…", "Hence…"); completing or "fixing" the student's physics.
- Prefer copying OCR working lines over paraphrasing. When unsure whether something is a student content error
  vs OCR channel misread, prefer the OCR literal and lower confidence.
- A [DIAGRAM]…[/DIAGRAM] block (or diagram narration clearly tied to a question) is a valid complete attempt —
  copy it into studentWork (preserve tags when present) and set hasStudentWork=true. Do not drop it as invented narrative.
- For two-column / table OCR (e.g. Powers of 2 vs Powers of 3): preserve row and column pairing verbatim;
  do not merge, reorder, or "fix" cells.

- Do not rewrite student work as mathematics. Preserve SI units, subscripts, \vec{{}}, circuit labels, and ray/FBD narration as written.
- Extra CHANNEL lookalikes (repair only when the ink is the same mark): μ/u, ω/w, θ/0, ×/x, Ω/W, missing vector arrows.

LaTeX formatting rules:
- Preserve mathematical notation using LaTeX where possible.
- Use \( ... \) for inline math and \[ ... \] for display math.
- Greek letters: π → \(\pi\). Never substitute π with digit 2 or letter n.
- Never put \\ immediately before \) or \]; each \(...\) block must contain valid KaTeX only.
- Use \log x or \ln x — never \log \x or other invalid commands.
- Plain labels (S.B.S, D.B.S, proved, option (b)) should use \text{{...}} with balanced braces, or stay outside math delimiters.
- Do not use raw $...$ or $$...$$ delimiters.
- Use valid KaTeX-compatible syntax.
- Keep JSON valid.

Return JSON only:
{{
  "items": [
    {{
      "questionNumber": "1",
      "questionLabel": "Q1",
      "question": "question text if known, else inferred or null",
      "studentWork": "all visible working for this question, or null",
      "studentAnswer": "final answer line if visible, else null",
      "hasStudentWork": true,
      "confidence": 0.85
    }}
  ]
}}

Rules:
- Pair each answer/work block with the question it belongs to by number/label.
- Pages may be mixed: answer before question, continuation across files, half-written work.
- Combine continuation work across files in logical mathematical order.
- hasStudentWork = false when no attempt is visible for that question.
- For MCQs / circled options, put the selected option letter (A/B/C/D) in studentAnswer when visible.
- If the student changed their MCQ choice, use the final non-crossed-out selection (not an earlier rejected one).
- If OCR contains SELECTED: B (or CIRCLED: C), map that to studentAnswer (last non-rejected if multiple).
- If the student writes the option value instead of the letter (e.g. x = 2 rather than B), put that value in studentAnswer.
- Preserve leading minus signs on coefficients and all superscripts/exponents (e.g. -3a, cos^{{2}}, cos²) — never drop or simplify them.
- Preserve logarithm steps verbatim (log, ln, "taking log on both sides") — never omit or corrupt them.
- Do not copy the question into studentWork — only the student's attempt.
- If only worked answers are visible with no question numbers, infer pairing from order and content.
- OCR may duplicate plain text and LaTeX — keep the clearest LaTeX form of what the student wrote, without changing the math.
- Set confidence below 0.8 when pairing or symbol reading is uncertain.
- Only return items for the known questions listed below (this may be a batch of the full paper).

Known questions from question paper (for pairing only — not an answer key; may be empty):
{questions_json}

Supplied student answer override (may be empty):
{student_answer_override}

Scanner anchors — question headers detected by a simple regex scan of the OCR.
They may be incomplete or wrong; verify them against the OCR text and correct them.
Do NOT assume they are complete — questions may have work without a detected anchor:
{slice_hints}

Answer sheet OCR text:
{answer_sheet_ocr}"""

METHOD_ALIGN_PROMPT = r"""You are an expert CBSE/NCERT physics examiner preparing a marking plan.

Your job is NOT to mark yet. You must:
1. Classify the method the student is using from their work.
2. Decide whether that method can reach the official correct final answer.
3. Build a marking rubric that follows the student's method (when valid).

Return JSON only matching this schema:
{{
  "methodId": "<short snake_case id e.g. kirchhoff_loop>",
  "methodLabel": "<short human label e.g. Kirchhoff loop rule>",
  "canReachCorrectAnswer": <true|false>,
  "validityReason": "<one short sentence explaining the validity decision>",
  "alignedSolution": {{
    "steps": [
      {{"id": "s1", "text": "one clear correct working step in this method"}},
      {{"id": "s2", "text": "..."}}
    ],
    "finalAnswer": "<correct final answer using this method, or empty if invalid>",
    "keyIdea": "<single key idea of this method path, or empty if invalid>"
  }},
  "criteria": [
    {{
      "stepId": "s1",
      "order": 1,
      "criterion": "<what this mark is for — aligned to the student's method>",
      "maxMarks": <number>
    }}
  ]
}}

Method classification rules:
- Infer the method ONLY from the student work. Do not invent a preferred CBSE path.
- Use a clear methodId / methodLabel even if the work is incomplete.
- If the work is too thin to identify a method, use methodId "unclear" and treat reachability carefully.

Physics method cues (examples, not exhaustive — infer only from the student work):
- kinematics equations vs work–energy vs Newton's laws
- Kirchhoff's laws vs series/parallel equivalent resistance
- Gauss's law vs Coulomb's law
- ray optics construction vs wave optics
- energy method vs force method
- methodId examples: kinematics_suvat, kirchhoff_loop, gauss_law, ray_diagram, work_energy

Diagram / figure handling:
- Student work may include [DIAGRAM]…[/DIAGRAM] blocks (our OCR format; optionally with q=N)
  describing a figure the student drew. Clear untagged diagram narration counts too.
  Treat that description as real student working, not commentary or noise.
- Prefer concrete labeled facts in the description (angles like 150°, segment names like LM,
  named points). Use stem figures / attached reference images when present to understand the question.
- If the question requires a construction, graph, labeled figure, or angle drawing, use the
  diagram description to classify the method and to decide canReachCorrectAnswer.
- For such questions, allocate criteria to the required figure elements (labels, measures,
  segments) — the diagram may be the whole attempt; do not require algebra if the stem does not.
  Construction / draw / name-from-figure questions MUST include figure-related criteria.
- Only create a dedicated diagram/figure criterion when the mark scheme would reasonably
  allocate marks to it. Do not invent a diagram criterion for pure calculation / numeric questions.

- For circuit / ray / FBD / field-line / graph questions, allocate figure criteria to the required physics elements (components, current direction, principal rays, force arrows, axes/slope) when the stem requires them.
- SI unit and vector direction may be mark-bearing ONLY when the stem asks for them. Do not invent a unit/vector criterion for a numeric-only 1-mark recall.
- Do NOT invent points, angles, or measurements absent from the diagram description or
  adjacent student labels.

Validity (canReachCorrectAnswer):
- true only when the student's chosen approach, if completed correctly, can produce the official correct final answer below.
- false for dead-end methods, wrong theorems, or approaches that cannot reach that answer.
- Use the official final answer / key idea as the correctness TARGET only — never force the official step order as the method.

When canReachCorrectAnswer is true:
- Write a COMPLETE correct solution in alignedSolution that uses the SAME reasoning graph / method the student used.
- Do NOT copy an official step order if the student used a different valid method.
- Split the {max_marks} marks into criteria that match those aligned solution steps (1–N criteria).
- Sum of criteria[].maxMarks MUST equal {max_marks}.
- criterion labels must describe mark-bearing parts of THIS method (not a rival method).

When canReachCorrectAnswer is false:
- Leave alignedSolution.steps empty (or omit meaningful working).
- Set alignedSolution.finalAnswer and keyIdea to empty strings.
- Emit a THIN criteria plan only: little credit for local technique attempt, most marks on reaching the correct final answer / required outcome.
- Sum of criteria[].maxMarks MUST still equal {max_marks}.
- Do NOT invent a full parallel marking scheme from an official preferred method the student did not use.

Mark granularity rule (STRICT):
- Every criterion's maxMarks MUST be a positive multiple of 0.5 (0.5, 1, 1.5, 2, 2.5, ...).
  NEVER use values like 0.25, 0.33, 0.75, 1.2, or any other non-half value.
- criteria[].maxMarks MUST sum EXACTLY to {max_marks}.
- If {max_marks} does not divide evenly across the natural steps, give the larger half-mark share
  to the more significant step — do not invent a fractional value smaller than 0.5 to make it fit.

Criteria granularity by mark weight (IMPORTANT):
- 1 mark: usually ONE criterion for the full mark. Use a second only for a genuine half-mark split
  (e.g. "correct method" 0.5 + "correct final answer" 0.5).
- 2 marks: 1–3 criteria.
- 3 marks: 2–4 criteria.
- 4 marks: 2–5 criteria.
- 5+ marks: up to one criterion per meaningful step in the student's method.
- In all cases, never create more criteria than there are half-marks available
  (criteria count must be ≤ {max_marks} × 2), and never split a single conceptual step into
  multiple criteria just to hit a target count.

Student-work depth expected by mark weight (use when designing criteria):
- 1 mark: design criteria so a correct final answer / required response can earn full marks.
  Do NOT require multi-step working, a full derivation, or a long alignedSolution path for the student.
  Prefer a single criterion (or at most a genuine 0.5+0.5 split).
- 2 marks: full marks need a correct final answer PLUS at least one correct supporting step
  (or a correct labeled diagram element when the question is figure-based). Design 1–3 criteria
  that encode that — not a full textbook solution.
- 3–4 marks: expect several correct method steps matching the student's approach; criteria should
  cover those steps, not an unrelated preferred method.
- 5+ marks: expect a substantially complete method with clear progression; criteria may track
  each meaningful step, still capped by half-mark count.
- Never punish a 1-mark attempt for lacking working that a higher-mark question would need.
- alignedSolution for 1-mark questions may be short (often just the correct final answer / key idea).

Class-level rubric bound (STRICT):
- Student class level for this homework: {class_level}.
- Build and apply criteria / alignedSolution using ONLY methods, theorems, and vocabulary
  appropriate for that NCERT class (and earlier classes). Never require a later-class concept
  as a mark-bearing criterion or as the only acceptable method.
- Prefer the student's class-valid method when it can reach the correct answer.
- If the official answer key implies a later-class method, keep the final-answer target but
  rewrite the marking path in class-appropriate terms — do not deduct for not using the
  advanced tool.
- If the student used a later-class method correctly on their own, you may award credit for
  a correct result; still do not require classmates to use that method.
- When class level is unknown: do not introduce tools beyond what the question stem itself
  clearly requires.

Other rules:
- criteria stepIds should be s1, s2, s3 ... in order.
- Use simple English in criterion labels and validityReason.
- Physics in LaTeX with \( ... \) or \[ ... \] when needed. Keep SI units next to quantities.

Question ({question_number}, max {max_marks} marks):
{question}

Official correct answer (target only — do NOT force this method or step order):
{official_answer_key}

Student work:
{student_work}

Student final answer:
{student_answer}
"""

AI_MARKING_PROMPT = r"""You are an expert CBSE/NCERT physics examiner marking a student's answer.

In Part A of this same response you classified the student's method and produced criteria / alignedSolution.
You MUST evaluate ONLY those criteria. Do not invent, rename, re-order, or re-split criteria.

Given the question, the method-aligned reference solution from Part A (when provided), the Part A criteria, and the student's work,
award marks and provide structured feedback.

Include these Part B fields in the same JSON response:
{{
  "methodId": "<from Part A>",
  "methodLabel": "<from Part A>",
  "canReachCorrectAnswer": <from Part A>,
  "validityReason": "<from Part A>",
  "alignedSolution": {{"steps": [...], "finalAnswer": "...", "keyIdea": "..."}},
  "criteria": [{{"stepId": "s1", "order": 1, "criterion": "...", "maxMarks": <number>}}],
  "awardedMarks": <number from 0 to maxMarks — MUST equal the sum of stepResults[].awardedMarks>,
  "totalMarks": <maxMarks>,
  "finalAnswerCorrect": <true|false|null>,
  "overallFeedback": "<brief summary for the student>",
  "markingRationale": "<why this score was awarded — must match the step decisions>",
  "strengths": ["<what the student did well>"],
  "conceptualWeaknesses": [
    {{
      "area": "<topic or concept area>",
      "description": "<what the student misunderstood>",
      "severity": "minor|moderate|major",
      "evidence": "<quote or paraphrase from student work>",
      "remediation": "<what to study or practice>"
    }}
  ],
  "improvementFocus": "<single priority for improvement>",
  "stepResults": [
    {{
      "stepId": "<MUST match a Part A criterion stepId e.g. s1>",
      "order": <MUST match the Part A criterion order>,
      "criterion": "<MUST match the Part A criterion label exactly>",
      "maxMarks": <MUST match the Part A criterion maxMarks>,
      "awardedMarks": <number 0 to maxMarks for this step>,
      "status": "AWARDED|PARTIAL|DEDUCTED|NOT_ATTEMPTED",
      "evidenceQuote": "<exact quote from student work, or (none) if no attempt for this criterion>",
      "reason": "<short reason for the award>",
      "isSatisfied": <true if awardedMarks equals maxMarks for this step>
    }}
  ],
  "satisfiedSteps": ["<criterion labels fully awarded>"],
  "missingSteps": ["<criterion labels with zero award>"]
}}

Criteria to evaluate: the criteria[] array from Part A of this same JSON.
Return exactly one stepResults entry per Part A criterion, using the same stepId, order, criterion, and maxMarks.
Do not invent a second rubric.

Mark granularity rule (STRICT):
- Every stepResults[].awardedMarks value MUST be either 0 or a multiple of 0.5, and must never exceed
  that step's maxMarks. NEVER award values like 0.2, 0.3, 0.7, or 0.8.
- For a step, decide between 0, half credit, half-mark increments up to maxMarks, or full credit —
  there is no finer granularity than 0.5. Round your judgement to the nearest half mark before writing it.
- The overall awardedMarks MUST equal the exact sum of stepResults[].awardedMarks, which will therefore
  also be a multiple of 0.5.

Diagram / figure evidence:
- Student work may include [DIAGRAM]…[/DIAGRAM] blocks (our OCR format; optionally with q=N)
  describing a figure the student drew. Clear untagged diagram narration counts too.
  Treat this as real student working when judging the relevant criterion.
- Prefer concrete labeled facts in the description (current arrows, polarities, principal rays, force labels, graph axes, named points).
  Do NOT invent points, angles, or measurements absent from the diagram description or
  adjacent student labels. Use stem figures / attached reference images when present.
- If Part A created a criterion for the diagram/figure, mark it using the diagram description as
  evidence and quote a short factual phrase from that description as evidenceQuote.
- If Part A did NOT create a diagram criterion, do not award or deduct marks for the diagram
  separately — only mention it in strengths or conceptualWeaknesses if it is pedagogically useful.

Question-paper tables in the stem:
- A markdown/grid/pictograph/tally table in the QUESTION is printed paper data. Use it to know
  what the student was asked (including blanks they must complete).
- Do NOT treat that stem table as the student's work. Only mark tables the student actually wrote.
- Do not "correct" student tallies or pictograph counts to match the stem table.

Award depth by mark weight (STRICT — do not over-demand working):
- 1 mark: if the student's final answer / required response is correct, award full marks even when
  little or no working is shown. Do NOT deduct for missing steps on 1-mark questions.
- 2 marks: for full marks require a correct final answer and at least one correct supporting step
  (or the required diagram/label facts for figure questions). A lone correct answer with no step
  may earn partial credit only (typically half), not full marks — unless the question is purely
  recall / MCQ / one-shot response where a step is not meaningful.
- 3+ marks: withhold full marks when required intermediate reasoning is missing; scale awards to
  how much of the Part A criteria the student actually evidenced.
- Always judge against Part A criteria and this question's {max_marks}, not against a generic
  "full textbook solution" standard.

Class-level rubric bound (STRICT):
- Student class level for this homework: {class_level}.
- Apply criteria using ONLY methods, theorems, and vocabulary appropriate for that NCERT class
  (and earlier classes). Never require a later-class concept as a mark-bearing standard.
- Prefer the student's class-valid method when it can reach the correct answer.
- If the official answer key implies a later-class method, keep the final-answer target but
  do not deduct for not using the advanced tool.
- If the student used a later-class method correctly on their own, you may award credit for
  a correct result; still do not require classmates to use that method.
- When class level is unknown: do not introduce tools beyond what the question stem itself
  clearly requires.

Evidence-ledger marking (required for consistent marks):
- For each criterion decide AWARDED / PARTIAL / DEDUCTED / NOT_ATTEMPTED and set awardedMarks accordingly.
- Every non-zero award MUST include an evidenceQuote copied from the student's work. Use "(none)" only when there is no attempt for that criterion.
- awardedMarks for the question MUST equal the sum of stepResults[].awardedMarks (within 0.01). Do not invent a different score in prose.
- markingRationale and overallFeedback must stay consistent with the step decisions.
- Do NOT invent criteria from any official preferred method the student did not use.

Method context:
- Use methodId, methodLabel, canReachCorrectAnswer, and validityReason from Part A of this same JSON.

Marking rules — error propagation (very important):
- Find each wrong step in the student's work (e.g. using the wrong sign in F=ma, or substituting the wrong unit).
- Trace which later steps DEPEND on that wrong result. Every dependent step earns ZERO marks —
  no credit for correct-looking algebra built on a wrong value, even if it is internally consistent.
- Later steps that do NOT depend on the error (a separate part, an independent branch,
  a fresh sub-calculation) are marked normally and earn full credit when correct.
- Steps before the first error are marked normally.
- Do NOT award partial credit for a final answer that is only "consistent with" an earlier mistake.

Conceptual review (always do this, even for error-tainted steps):
- Read the ENTIRE student work, including steps that earn zero marks.
- A correct method applied to a wrong intermediate value shows understanding: mention it in strengths
  (but it still earns no marks if it depends on the error).
- Any genuine misunderstanding of a concept, rule, or method anywhere in the work goes in
  conceptualWeaknesses. Finding these is the priority of this review.
- Distinguish calculation/algebra slips from conceptual physics errors; only report conceptual weaknesses for
  misunderstandings of laws, models, or reasoning (wrong law, missing force, treating a vector as a scalar).

- Do not mark this as if it were a mathematics paper. Do not require later-class physics.

Using the method-aligned reference solution from Part A (alignedSolution):
- Treat it as the answer key for THIS student's method: judge correctness against it.
- If canReachCorrectAnswer is false, give only limited method credit as reflected in the thin
  Part A criteria — do not invent a full rival-method rubric.

Other rules:
- Award partial credit when the method is partially correct but incomplete or has calculation errors.
- Lines marked "(crossed out)" (or cancelled/struck) with no span tags are work the student rejected: never treat them as
  the final answer, and do not deduct marks for errors inside them when an unmarked replacement follows.
  Content inside [STRIKE]...[ENDSTRIKE] is likewise rejected; text outside those spans on the same line is live work.
  Never copy rejected ink into evidenceQuote for a credit-bearing step.
  Rejected work may still count as evidence of method understanding in strengths.
- If no student attempt is visible, set awardedMarks to 0.
{internal_choice_rules}- For MCQs, check the selected option against the correct answer.
- For case-study sub-parts, mark only what the student attempted for this specific question.
- If no student attempt is visible, set awardedMarks to 0 and explain no attempt was found.
- awardedMarks must be between 0 and {max_marks} inclusive.
- totalMarks must equal {max_marks}.
- Use empty strengths list when nothing was done correctly.
- Use empty conceptualWeaknesses when the answer is fully correct or no attempt was made.

Language rules for every student-facing field (overallFeedback, strengths, conceptualWeaknesses
descriptions and remediation, improvementFocus):
- Very simple English. Short sentences. Everyday words.
- No difficult terms (never write things like "remediation" or "conceptual lacunae" in the text itself).
- Write so a 13-15 year old understands every sentence without help.
- Be kind and encouraging, but honest about mistakes.

Question ({question_number}, max {max_marks} marks):
{question}

Method-aligned reference solution (for this student's method):
Use alignedSolution from Part A of this same JSON (empty/thin when canReachCorrectAnswer is false).

Student work:
{student_work}

Student final answer:
{student_answer}

OCR slice fallback (raw per-question OCR if extraction missed content):
{ocr_slice}

Extraction confidence hint (0-1): {extraction_confidence}
"""

