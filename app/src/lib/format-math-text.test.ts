/**
 * Regression fixtures for MCQ option math wrapping (Abhishekh Q13–Q14).
 * Run: npm run test:math -w app
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatMathText } from './format-math-text.ts'
import {
  sanitizeMcqFragment,
  stripLeadingQuestionNumber,
  parseMcqBody,
} from './worksheet/mcq-body-parser.ts'
import { tokenizeMathSegments } from './tokenize-math-segments.ts'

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
