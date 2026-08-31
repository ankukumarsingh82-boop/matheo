/**
 * Regression fixtures for MCQ option math wrapping (Abhishekh Q13–Q14).
 * Run: npm run test:math -w app
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatMathText, leftoverMathInProse, wrapBareDisplayEnvironments } from './format-math-text.ts'
import {
  sanitizeMcqFragment,
  sanitizeMcqStem,
  stripLeadingQuestionNumber,
  stripMcqOptionsFromPrompt,
  parseMcqBody,
} from './worksheet/mcq-body-parser.ts'
import { tokenizeMathSegments } from './tokenize-math-segments.ts'
import { CONTINUITY_CASES_STEM } from './worksheet/__fixtures__/mcq-latex-shapes.ts'

describe('formatMathText — MCQ option expressions', () => {
  it('wraps set-membership options without a hyphen as one inline math block', () => {
    const out = formatMathText(String.raw`x \in [5, \infty)`, 'llm-math')
    assert.equal(out, String.raw`\(x \in [5, \infty)\)`)
    assert.ok(!out.includes(String.raw`\(\in [5\)`), out)
  })

  it('keeps \\left/\\frac/\\right options as one block (no comma split)', () => {
    const a = formatMathText(String.raw`x \in \left(\frac{9}{2}, \infty\right)`, 'llm-math')
    const b = formatMathText(String.raw`x \in \left[\frac{9}{2}, \infty\right)`, 'llm-math')
    assert.equal(a, String.raw`\(x \in \left(\frac{9}{2}, \infty\right)\)`)
    assert.equal(b, String.raw`\(x \in \left[\frac{9}{2}, \infty\right)\)`)
    assert.ok(!a.includes(String.raw`\frac{9}{2}\)`), a)
  })

  it('still wraps interval options that contain a hyphen', () => {
    const out = formatMathText(String.raw`x \in (-\infty, 5)`, 'llm-math')
    assert.equal(out, String.raw`\(x \in (-\infty, 5)\)`)
  })

  it('does not wrap class-section table rows as math', () => {
    const header = formatMathText('Class VI-A VI-B VI-C VI-D', 'llm-math')
    const data = formatMathText('Absent 3 7 5 2', 'llm-math')
    assert.equal(header, 'Class VI-A VI-B VI-C VI-D')
    assert.equal(data, 'Absent 3 7 5 2')
    assert.ok(!header.includes('\\('), header)
  })

  it('does not wrap tally rows as math because of / in ||||/', () => {
    const out = formatMathText('Jalebi ||||/ | 6', 'llm-math')
    assert.equal(out, 'Jalebi ||||/ | 6')
    assert.ok(!out.includes('\\('), out)
  })
})

describe('sanitizeMcqFragment — option pollution', () => {
  it('strips stray delimiters, [FIG_n], and Fig captions from option D-style text', () => {
    const cleaned = sanitizeMcqFragment(
      String.raw`x \in (5, \infty)\) [FIG_3] \text{Fig. 6.5}`,
    )
    assert.equal(cleaned, String.raw`x \in (5, \infty)`)
    assert.ok(!cleaned.includes('FIG_'), cleaned)
    assert.ok(!/\\text\{/i.test(cleaned), cleaned)
  })
})

describe('stripLeadingQuestionNumber — glued / double numbers', () => {
  it('strips 14.The and 14. 14.The', () => {
    assert.equal(
      stripLeadingQuestionNumber('14.The shaded part', '14'),
      'The shaded part',
    )
    assert.equal(
      stripLeadingQuestionNumber('14. 14.The shaded part', '14'),
      'The shaded part',
    )
  })
})

describe('sanitizeMcqStem — leaked option A', () => {
  it('strips trailing A.\\ 4 from a pictograph stem', () => {
    const stem = [
      String.raw`Q3. In a pictograph, one \(\star\) stands for 5 books.`,
      String.raw`A student has: \(\star\ \star\ \star\ \star\)`,
      'How many books does this show?',
      String.raw`A.\ 4`,
    ].join('\n')
    const out = sanitizeMcqStem(stem)
    assert.ok(!/A\.\s*\\?\s*4/.test(out), out)
    assert.match(out, /How many books does this show\?/)
    const stripped = stripMcqOptionsFromPrompt(stem, [
      { key: 'A', text: '4' },
      { key: 'B', text: '15' },
      { key: 'C', text: '20' },
      { key: 'D', text: '25' },
    ])
    assert.ok(!/A\.\s*\\?\s*4/.test(stripped), stripped)
  })
})

describe('parseMcqBody — Abhishekh double-wrap', () => {
  it('parses stem-only chunk + double-wrapped options', () => {
    const body =
      String.raw`\(If \(x < 7\), then\) \qquad \(\( (a) -x < -7\)\) \qquad \(\( (b) -x \le -7\)\) \qquad \(\( (c) -x > -7\)\) \qquad \(\( (d) -x \ge -7\)\)`
    const parsed = parseMcqBody(body)
    assert.ok(parsed)
    assert.ok(!/\\qquad/i.test(parsed!.stem), parsed!.stem)
    assert.equal(parsed!.options.length, 4)
    assert.equal(parsed!.options[0].text, '-x < -7')
  })
})

describe('formatMathText — bare display environments', () => {
  it('wraps a mixed cases stem so KaTeX sees the piecewise block', () => {
    const out = formatMathText(CONTINUITY_CASES_STEM, 'llm-math')
    assert.match(out, /\\\[\\begin\{cases\}/)
    assert.match(out, /\\end\{cases\}\\\]/)
    const tokens = tokenizeMathSegments(out)
    const display = tokens.find((token) => token.startsWith('\\[') && token.includes('\\begin{cases}'))
    assert.ok(display, `expected display cases token, got ${JSON.stringify(tokens)}`)
    for (const token of tokens) {
      if (token.startsWith('\\[') || token.startsWith('\\(') || token.startsWith('$')) continue
      assert.equal(leftoverMathInProse(token), null, token)
    }
  })

  it('wraps a long bare cases block even without dollar math', () => {
    const stem = String.raw`\begin{cases}a_{1}=1+\frac{1}{2}+\frac{1}{3}+\frac{1}{4}+\frac{1}{5}+\frac{1}{6}+\frac{1}{7}+\frac{1}{8}+\frac{1}{9}+\frac{1}{10}, & n=1\\ a_{n}=n^{2}+n+1, & n>1\end{cases}`
    assert.ok(stem.length > 160, String(stem.length))
    const out = formatMathText(stem, 'llm-math')
    assert.equal(out.startsWith('\\['), true, out)
    assert.equal(out.includes('\\begin{cases}'), true)
    assert.equal(out.endsWith('\\]'), true, out)
  })

  it('wraps bare pmatrix and aligned on mixed delimiter lines', () => {
    const matrix = formatMathText(String.raw`Let A=\begin{pmatrix}1 & 0\\ 0 & 1\end{pmatrix} and $x=1$.`, 'llm-math')
    assert.match(matrix, /\\\[\\begin\{pmatrix\}/)
    const aligned = formatMathText(String.raw`Solve \begin{aligned}x+y&=1\\ x-y&=0\end{aligned} for $x$.`, 'llm-math')
    assert.match(aligned, /\\\[\\begin\{aligned\}/)
  })

  it('does not double-wrap an already delimited cases block', () => {
    const src = String.raw`\[\begin{cases}a, & x<0\\ b, & x\ge 0\end{cases}\]`
    assert.equal(wrapBareDisplayEnvironments(src), src)
    assert.equal(formatMathText(src, 'llm-math'), src)
  })

  it('leaves ordinary prose alone', () => {
    const src = 'Choose the correct option from the following.'
    assert.equal(formatMathText(src, 'llm-math'), src)
  })
})

describe('tokenizeMathSegments — nested \\(', () => {
  it('keeps nested inline math as one token so \\qquad stays outside', () => {
    const src =
      String.raw`\(If \(x < 7\), then\) \qquad \(\( (a) -x < -7\)\)`
    const tokens = tokenizeMathSegments(src)
    assert.ok(
      tokens.some((t) => t.startsWith('\\(') && t.includes('x < 7')),
      `expected nested math token, got ${JSON.stringify(tokens)}`,
    )
    assert.ok(
      tokens.some((t) => /\\qquad/.test(t) && !t.startsWith('\\(')),
      `expected bare \\qquad token, got ${JSON.stringify(tokens)}`,
    )
  })
})
