/**
 * The MathText fallback and the PDF report share this converter, so an operator
 * that silently disappears here shows up as a wrong question on screen and on
 * paper. Run: npm run test:math -w app
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { plainReportText } from './reportText.ts'

describe('plainReportText — inequality and set symbols', () => {
  it('keeps \\le / \\ge operators instead of dropping them', () => {
    assert.equal(plainReportText(String.raw`-x \le -7`), '-x ≤ -7')
    assert.equal(plainReportText(String.raw`-x \ge -7`), '-x ≥ -7')
    assert.equal(plainReportText(String.raw`-x \leq -7`), '-x ≤ -7')
  })

  it('converts set notation readably', () => {
    assert.equal(
      plainReportText(String.raw`x \in (-\infty, -7) \cup [11, \infty)`),
      'x ∈ (-∞, -7) ∪ [11, ∞)',
    )
    assert.equal(plainReportText(String.raw`x \notin A \cap B`), 'x ∉ A ∩ B')
  })

  it('does not mangle \\left/\\right while replacing \\le', () => {
    assert.equal(
      plainReportText(String.raw`x \in \left(\frac{9}{2}, \infty\right)`),
      'x ∈ ((9)/(2), ∞)',
    )
  })

  it('strips inline math delimiters and \\text wrappers', () => {
    assert.equal(
      plainReportText(String.raw`If \(x < 7\), then \text{option a}`),
      'If x < 7, then option a',
    )
  })
})
