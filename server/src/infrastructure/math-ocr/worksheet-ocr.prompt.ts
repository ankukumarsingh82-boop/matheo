/** OCR prompt aligned with services/corrector/app/ocr.py OCR_PROMPT symbol rules. */
export const WORKSHEET_OCR_PROMPT = `Convert this math image or PDF into clean text and LaTeX, like a Mathpix OCR result.
Preserve all equations, symbols, line breaks, question labels, diagram captions, and all visible student work.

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
- Fractions: always \\frac{numerator}{denominator}; preserve numerator/denominator orientation.`;
