/**
 * Regression corpus for worksheet LaTeX rendering.
 *
 * `DAMAGED_MCQ_SHAPES` are the malformed shapes observed from corrector/OCR
 * output that previously reached the teacher card and broke KaTeX.
 * `EXTRACT_CORPUS_BODIES` is a trimmed copy of a real extract run
 * (Abhishekh assignment 1, 24 questions) so parser changes are always
 * validated against production-shaped input.
 */

export type DamagedMcqShape = {
  name: string
  body: string
  /** Expected option texts after parse + sanitize, when the shape is a full MCQ. */
  expectedOptions?: string[]
  /** Substring that must NOT survive into the displayed stem. */
  stemMustNotContain?: string[]
}

export const DAMAGED_MCQ_SHAPES: DamagedMcqShape[] = [
  {
    name: 'stray brace after \\text label (flat)',
    body: String.raw`If \(x < 7\), then \qquad \text{a} } -x < -7 \qquad \text{b} } -x \le -7 \qquad \text{c} } -x > -7 \qquad \text{d} } -x \ge -7`,
    expectedOptions: [
      String.raw`-x < -7`,
      String.raw`-x \le -7`,
      String.raw`-x > -7`,
      String.raw`-x \ge -7`,
    ],
    stemMustNotContain: ['\\text{', '\\qquad'],
  },
  {
    name: 'nested double wraps with paren labels (real extract shape)',
    body: String.raw`\(If \(x < 7\), then\) \qquad \(\( (a) -x < -7\)\) \qquad \(\( (b) -x \le -7\)\) \qquad \(\( (c) -x > -7\)\) \qquad \(\( (d) -x \ge -7\)\)`,
    expectedOptions: [
      String.raw`-x < -7`,
      String.raw`-x \le -7`,
      String.raw`-x > -7`,
      String.raw`-x \ge -7`,
    ],
    stemMustNotContain: ['\\qquad'],
  },
  {
    name: 'nested wrap that naive peel corrupts into \\(\\text{a',
    body: String.raw`\(If \(x < 7\), then \(\text{a}\)\) \qquad \(-x < -7\) \qquad \(-x \le -7\)`,
    stemMustNotContain: ['\\text{'],
  },
  {
    name: 'open-math label plus stray brace',
    body: String.raw`If \(x < 7\), then \(\text{a} } -x < -7\) \qquad \(\text{b} } -x \le -7\) \qquad \(\text{c} } -x > -7\) \qquad \(\text{d} } -x \ge -7\)`,
    expectedOptions: [
      String.raw`-x < -7`,
      String.raw`-x \le -7`,
      String.raw`-x > -7`,
      String.raw`-x \ge -7`,
    ],
    stemMustNotContain: ['\\text{'],
  },
  {
    name: 'closed label span then stray brace on each option',
    body: String.raw`If \(x < 7\), then \(\text{a}\) } -x < -7 \qquad \(\text{b}\) } -x \le -7 \qquad \(\text{c}\) } -x > -7 \qquad \(\text{d}\) } -x \ge -7`,
    expectedOptions: [
      String.raw`-x < -7`,
      String.raw`-x \le -7`,
      String.raw`-x > -7`,
      String.raw`-x \ge -7`,
    ],
    stemMustNotContain: ['\\text{'],
  },
  {
    name: 'nested double wrap with \\text labels and stray braces',
    body: String.raw`\(If \(x < 7\), then\) \qquad \(\(\text{a} } -x < -7\)\) \qquad \(\(\text{b} } -x \le -7\)\) \qquad \(\(\text{c} } -x > -7\)\) \qquad \(\(\text{d} } -x \ge -7\)\)`,
    expectedOptions: [
      String.raw`-x < -7`,
      String.raw`-x \le -7`,
      String.raw`-x > -7`,
      String.raw`-x \ge -7`,
    ],
    stemMustNotContain: ['\\text{', '\\qquad'],
  },
]

/**
 * Option fragments that must survive cleanup untouched — half-open intervals
 * are valid set notation and must never be treated as truncated or repaired.
 */
export const VALID_OPTION_FRAGMENTS: string[] = [
  String.raw`x \in (-\infty, -7) \cup [11, \infty)`,
  String.raw`x \in [10, \infty)`,
  String.raw`x \in (-\infty, 10]`,
  String.raw`x \in \left(\frac{9}{2}, \infty\right)`,
  String.raw`x \in \left(-\infty, \frac{9}{2}\right]`,
  String.raw`\frac{x}{b} \le \frac{y}{b}`,
  String.raw`|x| \ge 3`,
  String.raw`\text{cannot say}`,
]

/** Class 12 Continuity stem that previously rendered as raw `\begin{cases}` next to `$x=\pi/2$`. */
export const CONTINUITY_CASES_STEM = String.raw`If f(x)=\begin{cases}\dfrac{1- \sin^3 x}{3\cos^2 x}, & x<\pi/2\\ a, & x=\pi/2\\ \dfrac{b(1-\sin x)}{(\pi- 2x)^2}, & x>\pi/2\end{cases} is continuous at $x = \pi/2$, then value of $a$ and $b$ are-`

/** Fragments that are genuinely damaged and must be flagged by damage detection. */
export const DAMAGED_FRAGMENTS: string[] = [
  String.raw`} -x \le -7`,
  String.raw`\} -x \le -7`,
  String.raw`\) } -x \le -7`,
  String.raw`If \(x < 7\), then \(\text{`,
  String.raw`If \(x < 7\), then \(`,
  String.raw`x \in (10, \infty`,
]

/**
 * Verbatim question bodies from a real corrector extract run.
 * Every derived stem and option must render through KaTeX.
 */
export const EXTRACT_CORPUS_BODIES: string[] = [
  String.raw`\(If \(x < 7\), then\) \qquad \(\( (a) -x < -7\)\) \qquad \(\( (b) -x \le -7\)\) \qquad \(\( (c) -x > -7\)\) \qquad \(\( (d) -x \ge -7\)\)`,
  String.raw`\(If \(-3x + 17 < -13\), then\) \qquad \(\( (a) x \in (10, \infty)\)\) \qquad \(\( (b) x \in [10, \infty)\)\) \qquad \(\( (c) x \in (-\infty, 10]\)\) \qquad \(\( (d) x \in [-10, 10)\)\)`,
  String.raw`\(Given that \(x, y\) and \(b\) are real numbers and \(x < y, b > 0\), then\) \qquad \(\( (a) \frac{x}{b} < \frac{y}{b}\)\) \qquad \(\( (b) \frac{x}{b} \le \frac{y}{b}\)\) \qquad \(\( (c) \frac{x}{b} > \frac{y}{b}\)\) \qquad \(\( (d) \frac{x}{b} \ge \frac{y}{b}\)\)`,
  String.raw`\(If \(x\) is a real number and \(|x| < 5\), then\) \qquad \(\( (a) x \ge 5\)\) \qquad \(\( (b) -5 < x < 5\)\) \qquad \(\( (c) x \le -5\)\) \qquad \(\( (d) -5 \le x \le 5\)\)`,
  String.raw`\(If \(x\) and \(a\) are real numbers such that \(a > 0\) and \(|x| > a\), then\) \qquad \(\( (a) x \in (-a, \infty)\)\) \qquad \(\( (b) x \in [-\infty, a]\)\) \qquad \(\( (c) x \in (-a, a)\)\) \qquad \(\( (d) x \in (-\infty, -a) \cup (a, \infty)\)\)`,
  String.raw`\(If \(|x - 1| > 5\), then\) \qquad \(\( (a) x \in (-4, 6)\)\) \qquad \(\( (b) x \in [-4, 6]\)\) \qquad \(\( (c) x \in (-\infty, -4) \cup (6, \infty)\)\) \qquad \(\( (d) x \in (-\infty, -4) \cup [6, \infty)\)\)`,
  String.raw`\(If \(|x + 2| \le 9\), then\) \qquad \(\( (a) x \in (-7, 11)\)\) \qquad \(\( (b) x \in [-11, 7]\)\) \qquad \(\( (c) x \in (-\infty, -7) \cup (11, \infty)\)\) \qquad \(\( (d) x \in (-\infty, -7) \cup [11, \infty)\)\)`,
  String.raw`\(The inequality representing the following graph is\) \qquad \(\( (a) |x| < 3\)\) \qquad \(\( (b) |x| \le 3\)\) \qquad \(\( (c) |x| > 3\)\) \qquad \(\( (d) |x| \ge 3\)  [FIG_1] Fig. 6.3\)`,
  String.raw`\(The linear inequality representing the solution set given in Fig. 6.4 [FIG_2] is\) \qquad \(\( (a) |x| < 5\)\) \qquad \(\( (b) |x| > 5\)\) \qquad \(\( (c) |x| \ge 5\)\) \qquad \(\( (d) |x| \le 5\)  Fig. 6.4\)`,
  String.raw`\(The solution set of the inequality \(|x + 2| \le 5\) is\) \qquad \(\( (a) (-7, 5)\)\) \qquad \(\( (b) [-7, 3]\)\) \qquad \(\( (c) [-5, 5]\)\) \qquad \(\( (d) (-7, 3)\)\)`,
  String.raw`\(If \(\frac{|x - 2|}{x - 2} \ge 0\), then\) \qquad \(\( (a) x \in [2, \infty)\)\) \qquad \(\( (b) x \in (2, \infty)\)\) \qquad \(\( (c) x \in (-\infty, 2)\)\) \qquad \(\( (d) x \in (-\infty, 2]\)\)`,
  String.raw`\(If \(|x + 3| \ge 10\), then\) \qquad \(\( (a) x \in [-13, 7]\)\) \qquad \(\( (b) x \in (-13, 7)\)\) \qquad \(\( (c) x \in (-\infty, -13) \cup (7, \infty)\)\) \qquad \(\( (d) x \in (-\infty, -13] \cup [7, \infty)\)\)`,
  String.raw`\(Solution of a linear inequality in variable x is represented on the number line as shown in Fig. 6.3. The solution can also be described as\) \qquad \(\( (a) x \in (-\infty, 5)\)\) \qquad \(\( (b) x \in (-\infty, 5]\)\) \qquad \(\( (c) x \in [5, \infty)\)\) \qquad \(\( (d) x \in (5, \infty)\)  Fig. 6.5 [FIG_3]\)`,
  String.raw`\(The shaded part of the number line in Fig. 6.4 can also be represented as\) \qquad \(\( (a) x \in \left(\frac{9}{2}, \infty\right)\)\) \qquad \(\( (b) x \in \left[\frac{9}{2}, \infty\right)\)\) \qquad \(\( (c) x \in \left(-\infty, \frac{9}{2}\right]\)\) \qquad \(\( (d) x \in \left(-\infty, \frac{9}{2}\right]\)\)`,
  String.raw`\(The shaded part of the number line in Fig. 6.5 can also be described as Fig. 6.7 [FIG_5]\) \qquad \(\( (a) (-\infty, 1) \cup (2, \infty)\)\) \qquad \(\( (b) (-\infty, 1] \cup [2, \infty)\)\) \qquad \(\( (c) (1, 2)\)\) \qquad \(\( (d) [1, 2]\)\)`,
  String.raw`\(If \(0 < x < 1\), which of the following is greatest?\) \qquad \(\( (a) x\)\) \qquad \(\( (b) x^2\)\) \qquad \(\( (c) \frac{1}{x}\)\) \qquad \(\( (d) \frac{1}{x^2}\)\)`,
  String.raw`\(If \(y > x\), then which expression will have the highest value, given that \(x\) and \(y\) are positive integers\) \qquad \(\( (a) x - y\)\) \qquad \(\( (b) xy\)\) \qquad \(\( (c) x + y\)\) \qquad \(\( (d) \text{cannot say}\)\)`,
  String.raw`\(If \(a\) and \(b\) are positive integers and \(\frac{a-b}{6.25} = \frac{8}{25}\), then\) \qquad \(\( (a) b > a\)\) \qquad \(\( (b) b < a\)\) \qquad \(\( (c) b = a\)\) \qquad \(\( (d) b \ge a\)\)`,
  String.raw`\(If \(p > q\) and \(r < 0\), then which of the following is true?\) \qquad \(\( (a) pr > qr\)\) \qquad \(\( (b) pr \ge qr\)\) \qquad \(\( (c) \frac{p}{r} > \frac{q}{r}\)\) \qquad \(\( (d) \frac{p}{r} < \frac{q}{r}\)    [CBSE 2024]\)`,
  String.raw`\(If \(-3x + 17 < -13\), then\) \qquad \(\( (a) x \in (10, \infty)\)\) \qquad \(\( (b) x \in [10, \infty)\)\) \qquad \(\( (c) x \in (-\infty, 10]\)\) \qquad \(\( (d) x \in [-10, 10]\)    [CBSE 2023]\)`,
  'Statement-1 (A): For any positive real number \\(x\\), \\(x + \\frac{1}{x} \\ge 2\\).\nStatement-2 (R): \\(AM \\ge GM\\).',
  'Statement-1 (A): If \\(a, b\\) are positive real numbers, then \\(\\frac{a}{b} + \\frac{b}{a} \\ge 2\\).\nStatement-2 (R): The sum of a positive real number and its reciprocal is always greater than or equal to 2.',
  'Statement-1 (R): The solution set of the inequality \\(|x - 4| < 2\\) is \\((2, 6)\\).\nStatement-2 (A): The solution set of the inequality on \\(\\left|\\frac{2}{x - 4}\\right| > 1\\) is \\((2, 4) \\cup (4, 6)\\).',
  'Statement-1 (A): If the product of three positive real numbers is 64, then the least value of their sum is 12.',
]
