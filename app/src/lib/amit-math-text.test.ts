/**
 * Regression fixtures for Solution-modal math prep (Try6 Q1-style LLM output).
 * Run: npm run test:math -w app
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import katex from 'katex'
import {
  prepareMathText,
  splitMathSegments,
  unwrapNestedMathWrappers,
} from './amit-math-text.ts'
import { validateAndRepairPreparedText } from './amit-math-validation.ts'

function countDelim(text: string, token: string): number {
  return text.split(token).length - 1
}

function assertPreparedMathRenders(prepared: string, label: string) {
  const bodies = [
    ...prepared.matchAll(/\\\(([\s\S]*?)\\\)/g),
    ...prepared.matchAll(/\\\[([\s\S]*?)\\\]/g),
  ]
  assert.ok(bodies.length >= 1, `${label}: no math spans in ${prepared}`)
  for (const match of bodies) {
    assert.doesNotThrow(
      () =>
        katex.renderToString(match[1], {
          displayMode: match[0].startsWith('\\['),
          throwOnError: true,
          strict: 'ignore',
        }),
      `${label}: KaTeX failed for ${JSON.stringify(match[1])} in ${prepared}`,
    )
  }
}

describe('prepareMathText — Try6 solution steps', () => {
  it('does not turn chain/power into a fraction', () => {
    const input =
      'Differentiate x = a\\cos^{3} t. Using the chain/power rule: \\\\dx/dt = a \\cdot 3\\cos^{2}t \\cdot (-\\sin t) = -3a\\cos^{2}t\\sin t.'
    const out = prepareMathText(input, 'block')
    assert.ok(!out.includes('\\frac{chain}{power}'), out)
    assert.ok(/chain\s*\/\s*power/.test(out.replace(/\\\(|\\\)/g, '')), out)
  })

  it('converts \\\\dy/dx and \\\\dx/dt into frac form inside delimiters', () => {
    const s1 =
      'Use the parametric derivative formula: \\\\dy/dx = (dy/dt)/(dx/dt). So we will find dy/dt and dx/dt.'
    const out = prepareMathText(s1, 'block')
    assert.ok(out.includes('\\frac{dy}{dx}'), out)
    assert.ok(out.includes('\\frac{dy}{dt}'), out)
    assert.ok(out.includes('\\frac{dx}{dt}'), out)
    assert.ok(!/\\\\d[xy]\//.test(out), out)
  })

  it('wraps bare trig/powers with balanced delimiters', () => {
    const input =
      'Differentiate x = a\\cos^{3} t. Using the chain/power rule: \\\\dx/dt = a \\cdot 3\\cos^{2}t \\cdot (-\\sin t) = -3a\\cos^{2}t\\sin t.'
    const out = prepareMathText(input, 'block')
    assert.ok(/\\\(.*\\cos\^\{3\}.*\\\)/.test(out) || out.includes('\\(\\cos^{3}'), out)
    assert.ok(out.includes('\\sin') || out.includes('\\cos'), out)
    assert.equal(countDelim(out, '\\('), countDelim(out, '\\)'), `unbalanced: ${out}`)
    assert.ok(!out.includes('^\\{'), out)
  })

  it('preserves existing good frac blocks', () => {
    const input =
      'Form the ratio and simplify: \\\\dy/dx = \\frac{3a\\sin^{2}t\\cos t}{-3a\\cos^{2}t\\sin t} = -\\frac{\\sin^{2}t\\cos t}{\\cos^{2}t\\sin t} = -\\frac{\\sin t}{\\cos t} = -\\tan t.'
    const out = prepareMathText(input, 'block')
    assert.ok(out.includes('\\frac{3a\\sin^{2}t\\cos t}{-3a\\cos^{2}t\\sin t}'), out)
    assert.ok(out.includes('\\frac{dy}{dx}'), out)
  })

  it('evaluates 3\\pi/4 without breaking prose', () => {
    const input =
      'Evaluate at t = 3\\pi/4. We have \\tan(3\\pi/4) = -1, so dy/dx = -(-1) = 1. Thus the required value is 1.'
    const out = prepareMathText(input, 'block')
    assert.ok(out.includes('\\frac{3\\pi}{4}'), out)
    assert.ok(out.includes('\\frac{dy}{dx}'), out)
    assert.ok(out.includes('Thus the required value is 1'), out)
    assert.ok(!/Thus the required value is 1\\\)/.test(out), out)
    assert.equal(countDelim(out, '\\('), countDelim(out, '\\)'), `unbalanced: ${out}`)
  })
})

describe('prepareMathText — bare trig must not eat English words', () => {
  it('leaves cosine, sine, tangent, second, and secant as prose', () => {
    const input =
      'The cosine function and the sine of the angle give the tangent of the circle on the second attempt, not the secant.'
    const out = prepareMathText(input, 'auto')
    assert.ok(out.includes('cosine'), out)
    assert.ok(out.includes('sine'), out)
    assert.ok(out.includes('tangent'), out)
    assert.ok(out.includes('second'), out)
    assert.ok(out.includes('secant'), out)
    assert.ok(!out.includes('\\cos ine') && !out.includes('\\(\\cos\\) ine'), out)
    assert.ok(!out.includes('\\sin e') && !out.includes('\\(\\sin e\\)'), out)
    assert.ok(!out.includes('\\tan gent') && !out.includes('\\(\\tan\\) gent'), out)
    assert.ok(!out.includes('\\sec ond') && !out.includes('\\(\\sec\\) ond'), out)
  })

  it('still wraps a real trig argument like tan t', () => {
    const out = prepareMathText('The slope is tan t at that point.', 'auto')
    assert.ok(/\\tan\s+t/.test(out) || out.includes('\\tan t'), out)
  })
})

describe('prepareMathText — feedback d(cos t)/dt and d/dt(cos t)', () => {
  it('typesets parenthesized derivatives in a What to improve description', () => {
    const input =
      'Sign of derivatives of sin and cos was handled incorrectly (treated d(cos t)/dt as + sin t or d(sin t)/dt as - cos t).'
    const out = prepareMathText(input, 'auto')
    assert.ok(!out.includes('d(cos t)/dt'), out)
    assert.ok(!out.includes('d(sin t)/dt'), out)
    assert.ok(out.includes('\\frac{d('), out)
    assert.ok(out.includes('\\cos'), out)
    assert.ok(out.includes('\\sin'), out)
    assert.ok(/\\\(.*\\frac/.test(out), out)
    assert.equal(countDelim(out, '\\('), countDelim(out, '\\)'), `unbalanced: ${out}`)
    assertPreparedMathRenders(validateAndRepairPreparedText(out), 'description')
  })

  it('typesets operator derivatives in Try this copy', () => {
    const input =
      'Review that d/dt(cos t) = - sin t and d/dt(sin t) = cos t. Practice a few chain-rule examples with trig functions.'
    const out = prepareMathText(input, 'auto')
    assert.ok(!/d\/dt\(cos t\)/.test(out), out)
    assert.ok(out.includes('\\frac{d}{dt}'), out)
    assert.ok(out.includes('\\cos'), out)
    assert.ok(out.includes('\\sin'), out)
    assert.ok(/\\\(.*\\frac\{d\}\{dt\}/.test(out), out)
    assert.ok(out.includes('chain-rule') || out.includes('chain'), out)
    assert.ok(!out.includes('\\frac{chain}{power}'), out)
    assert.equal(countDelim(out, '\\('), countDelim(out, '\\)'), `unbalanced: ${out}`)
    assertPreparedMathRenders(validateAndRepairPreparedText(out), 'remediation')
  })
})

describe('prepareMathText — Q4 nested / broken delimiters', () => {
  it('unwraps display wrapping a single inline math span', () => {
    const input =
      String.raw`\[ \(y=x\log\left(\frac{x}{a+bx}\right),\) \]`
    const unwrapped = unwrapNestedMathWrappers(input)
    assert.ok(unwrapped.startsWith('\\['), unwrapped)
    assert.ok(unwrapped.endsWith('\\]'), unwrapped)
    assert.ok(!/\\\[\s*\\\(/.test(unwrapped), unwrapped)
    assert.ok(unwrapped.includes('y=x\\log'), unwrapped)

    const out = prepareMathText(input, 'block')
    assert.ok(!/\\\[\s*\\\(/.test(out), out)
    assert.ok(out.includes('\\log'), out)
    assert.equal(countDelim(out, '\\['), countDelim(out, '\\]'), `unbalanced display: ${out}`)
  })

  it('keeps nested inline math as one segment (no mid-expression \\) leak)', () => {
    const line =
      String.raw`\(y=x\bigl(\(\log x-\log(a+bx)\)\bigr)\)`
    const segments = splitMathSegments(line)
    assert.equal(segments.length, 1, JSON.stringify(segments))
    assert.equal(segments[0].kind, 'math')
    assert.ok(segments[0].content.includes('log(a+bx)'), segments[0].content)
    assert.ok(!segments[0].content.includes('a+\\)'), segments[0].content)

    const out = prepareMathText(line, 'block')
    assert.ok(!/a\+\\\)/.test(out), out)
    assert.ok(!/bx\\\(/.test(out), out)
    // Inner nested \( \) must be stripped so KaTeX sees \bigl( ... \bigr)
    assert.ok(out.includes('\\bigl(\\log x-\\log(a+bx)\\bigr)'), out)
    assert.ok(!/\\bigl\(\\\(/.test(out), out)
    assert.equal(countDelim(out, '\\('), countDelim(out, '\\)'), `unbalanced: ${out}`)
  })

  it('preserves log identity inline math without delimiter debris', () => {
    const input =
      String.raw`Use \(\log \frac{m}{n}=\log m-\log n\) to rewrite the expression.`
    const out = prepareMathText(input, 'block')
    assert.ok(out.includes('\\log'), out)
    assert.ok(out.includes('\\frac{m}{n}') || out.includes('frac{m}{n}'), out)
    assert.ok(out.includes('to rewrite the expression'), out)
    assert.equal(countDelim(out, '\\('), countDelim(out, '\\)'), `unbalanced: ${out}`)
  })

  it('prepares a multi-step Q4-style derivative body without raw nested wrappers', () => {
    const input = [
      String.raw`Given \[ \(y=x\log\left(\frac{x}{a+bx}\right).\) \]`,
      String.raw`Use \(\log \frac{m}{n}=\log m-\log n\):`,
      String.raw`\(y=x\bigl(\(\log x-\log(a+bx)\)\bigr)\).`,
      String.raw`Differentiate: \(\frac{dy}{dx}=1\cdot \bigl(\log x-\log(a+bx)\bigr)+x\left(\frac{1}{x}-\frac{b}{a+bx}\right)\).`,
    ].join('\n')
    const out = prepareMathText(input, 'block')
    assert.ok(!/\\\[\s*\\\(/.test(out), out)
    assert.ok(!/\\\[\s*Use\s*\\\(/.test(out), out)
    assert.ok(!/a\+\\\)bx/.test(out), out)
    assert.ok(!/\\bigl\(\\\(/.test(out), out)
    assert.ok(out.includes('\\frac{dy}{dx}'), out)
    assert.ok(out.includes('\\frac{1}{x}'), out)
    assert.ok(out.includes('Use'), out)
    assert.equal(countDelim(out, '\\('), countDelim(out, '\\)'), `unbalanced inline: ${out}`)
    assert.equal(countDelim(out, '\\['), countDelim(out, '\\]'), `unbalanced display: ${out}`)
  })
})

describe('prepareMathText — stray solver line-break backslashes', () => {
  it('strips lone backslashes between display equations', () => {
    const input = [
      'The given equations are \\',
      '\\[ x - 2y + 4 = 0 \\]',
      '\\',
      'and',
      '\\[ 2x - y - 4 = 0 \\]',
      '\\',
    ].join('\n')
    const out = prepareMathText(input, 'block')
    assert.ok(out.includes('\\[') && out.includes('x - 2y + 4 = 0'), out)
    assert.ok(out.includes('2x - y - 4 = 0'), out)
    const lines = out.split('\n').map((line) => line.trim())
    assert.ok(
      !lines.some((line) => line === '\\' || /(?:^|\s)\\$/.test(line)),
      out,
    )
    assert.equal(countDelim(out, '\\['), countDelim(out, '\\]'), `unbalanced display: ${out}`)
  })

  it('keeps "we get" as prose instead of wrapping it as math', () => {
    const input = 'and \\(y = 2x - 4\\), we get \\'
    const out = prepareMathText(input, 'block')
    assert.ok(out.includes('we get'), out)
    assert.ok(!/\\\([^)]*we get/.test(out), out)
    assert.ok(!/(^|\s)\\(\s|$)/m.test(out), out)
    assert.equal(countDelim(out, '\\('), countDelim(out, '\\)'), `unbalanced: ${out}`)
  })
})
