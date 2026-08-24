/**
 * Regression fixtures for Solution-modal math prep (Try6 Q1-style LLM output).
 * Run: npm run test:math -w app
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { prepareMathText } from './amit-math-text.ts'

function countDelim(text: string, token: string): number {
  return text.split(token).length - 1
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
