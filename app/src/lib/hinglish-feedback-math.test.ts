/**
 * Hinglish homework feedback must typeset through the same CorrectorMathText path
 * as English (prepare → repair → KaTeX).
 *
 * Run: npm run test:math -w app
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import katex from 'katex'
import { prepareMathText } from './amit-math-text.ts'
import { validateAndRepairPreparedText } from './amit-math-validation.ts'

const ENGLISH =
  'You used the right related-rates method and differentiated correctly. You stopped with \\(dA/dt=32x\\) and did not substitute x=12 to get the numerical answer \\(83\\text{ cm}^2/\\text{s}\\). Also fix a small notation slip where dxdt was written as dudt.'

const HINGLISH =
  'Tumne right related-rates method use kiya aur differentiation bhi sahi ki. Lekin tum yahan ruk gaye jahan \\(dA/dt=32x\\) likha tha, aur numerical answer \\(83\\text{ cm}^2/\\text{s}\\) nikalne ke liye x=12 substitute nahi kiya. Ek choti si notation slip bhi fix kar lena jahan dxdt ko dudt likh diya gaya tha.'

function assertCorrectorPathRenders(text: string, mode: 'inline' | 'auto', label: string) {
  const prepared = validateAndRepairPreparedText(prepareMathText(text, mode))
  const mathBodies = [
    ...prepared.matchAll(/\\\(([\s\S]*?)\\\)/g),
    ...prepared.matchAll(/\\\[([\s\S]*?)\\\]/g),
  ]
  assert.ok(mathBodies.length >= 2, `${label}: expected math segments, got ${mathBodies.length} in ${prepared}`)
  for (const match of mathBodies) {
    assert.doesNotThrow(
      () =>
        katex.renderToString(match[1], {
          displayMode: match[0].startsWith('\\['),
          throwOnError: true,
          strict: 'ignore',
        }),
      `${label}: KaTeX failed for ${JSON.stringify(match[1])}`,
    )
  }
}

describe('Hinglish feedback math (CorrectorMathText path)', () => {
  it('renders English banner formulas', () => {
    assertCorrectorPathRenders(ENGLISH, 'inline', 'english')
  })

  it('renders Hinglish banner formulas', () => {
    assertCorrectorPathRenders(HINGLISH, 'auto', 'hinglish')
  })
})
