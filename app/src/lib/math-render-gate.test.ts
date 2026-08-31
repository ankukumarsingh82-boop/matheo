/**
 * Render gate: every stem/option derived from corrector output must survive the
 * real display path (sanitize -> formatMathText -> tokenize -> KaTeX) without a
 * parse error and without leftover unbalanced delimiters.
 *
 * Run: npm run test:math -w app
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import katex from 'katex'
import { formatMathText, leftoverMathInProse } from './format-math-text.ts'
import { tokenizeMathSegments } from './tokenize-math-segments.ts'
import {
  applyAssertionReasonOptions,
  extractMcqOptionsByLabelBoundaries,
  latexFragmentLooksDamaged,
  mcqOptionsLookTruncated,
  parseMcqBody,
  sanitizeMcqFragment,
  sanitizeMcqStem,
  stripMcqOptionsFromPrompt,
} from './worksheet/mcq-body-parser.ts'
import {
  CONTINUITY_CASES_STEM,
  DAMAGED_FRAGMENTS,
  DAMAGED_MCQ_SHAPES,
  EXTRACT_CORPUS_BODIES,
  VALID_OPTION_FRAGMENTS,
} from './worksheet/__fixtures__/mcq-latex-shapes.ts'

type GateFailure = { reason: string; detail: string }

/**
 * Mirrors MathText: tokenize the formatted string, KaTeX-parse each math token
 * strictly, and treat any residual raw delimiter in prose as a failure.
 */
export function checkRenderable(fragment: string): GateFailure | null {
  const formatted = formatMathText(fragment, 'llm-math')
  const tokens = tokenizeMathSegments(formatted)

  for (const token of tokens) {
    const isInline = token.startsWith('\\(') && token.endsWith('\\)')
    const isDisplay = token.startsWith('\\[') && token.endsWith('\\]')
    const isDollarBlock = token.startsWith('$$') && token.endsWith('$$') && token.length >= 4
    const isDollar =
      !isDollarBlock && token.startsWith('$') && token.endsWith('$') && token.length >= 2
    if (isInline || isDisplay || isDollarBlock || isDollar) {
      const tex = isDollar ? token.slice(1, -1) : token.slice(2, -2)
      try {
        katex.renderToString(tex, {
          displayMode: isDisplay || isDollarBlock,
          throwOnError: true,
          strict: 'ignore',
        })
      } catch (error) {
        return {
          reason: 'katex threw',
          detail: `${(error as Error).message} — token ${JSON.stringify(token)}`,
        }
      }
      continue
    }

    // Prose token: must not carry math delimiters or leftover display TeX.
    if (/\\\(|\\\)|\\\[|\\\]/.test(token)) {
      return {
        reason: 'unbalanced delimiter left in prose',
        detail: JSON.stringify(token),
      }
    }
    if (/\\text\{/.test(token)) {
      return { reason: 'raw \\text{ left in prose', detail: JSON.stringify(token) }
    }
    const leftover = leftoverMathInProse(token, { mixedDelimiters: true })
    if (leftover) {
      return { reason: leftover, detail: JSON.stringify(token) }
    }
  }

  return null
}

function assertRenderable(fragment: string, label: string) {
  const failure = checkRenderable(fragment)
  assert.equal(
    failure,
    null,
    `${label}: ${failure?.reason} :: ${failure?.detail} :: input ${JSON.stringify(fragment)}`,
  )
}

/** Derive the display stem + options the way the teacher card does. */
function deriveDisplay(body: string): { stem: string; options: string[] } {
  const assertionReason = applyAssertionReasonOptions(body)
  if (assertionReason) {
    return {
      stem: assertionReason.stem,
      options: assertionReason.options.map((option) => option.text),
    }
  }

  const parsed = parseMcqBody(body)
  if (parsed && parsed.options.length >= 2) {
    return {
      stem: parsed.stem,
      options: parsed.options.map((option) => sanitizeMcqFragment(option.text)),
    }
  }

  const boundary = extractMcqOptionsByLabelBoundaries(body)
  if (boundary.length >= 2) {
    return {
      stem: sanitizeMcqStem(stripMcqOptionsFromPrompt(body, boundary)),
      options: boundary.map((option) => sanitizeMcqFragment(option.text)),
    }
  }

  return { stem: sanitizeMcqStem(body), options: [] }
}

describe('render gate — damaged MCQ shapes', () => {
  for (const shape of DAMAGED_MCQ_SHAPES) {
    it(`renders after cleanup: ${shape.name}`, () => {
      const { stem, options } = deriveDisplay(shape.body)

      assertRenderable(stem, `${shape.name} stem`)
      options.forEach((text, index) => {
        assertRenderable(text, `${shape.name} option ${index}`)
        assert.ok(
          !/^\s*\\?\}/.test(text),
          `${shape.name} option ${index} kept a leading brace: ${JSON.stringify(text)}`,
        )
      })

      for (const forbidden of shape.stemMustNotContain ?? []) {
        assert.ok(
          !stem.includes(forbidden),
          `${shape.name} stem kept ${forbidden}: ${JSON.stringify(stem)}`,
        )
      }

      if (shape.expectedOptions) {
        assert.deepEqual(options, shape.expectedOptions, shape.name)
      }
    })
  }
})

describe('render gate — real extract corpus', () => {
  it('every derived stem and option renders through KaTeX', () => {
    const failures: string[] = []

    EXTRACT_CORPUS_BODIES.forEach((body, questionIndex) => {
      const { stem, options } = deriveDisplay(body)

      const stemFailure = checkRenderable(stem)
      if (stemFailure) {
        failures.push(
          `Q${questionIndex + 1} stem: ${stemFailure.reason} (${stemFailure.detail})`,
        )
      }

      options.forEach((text, optionIndex) => {
        const failure = checkRenderable(text)
        if (failure) {
          failures.push(
            `Q${questionIndex + 1} option ${optionIndex}: ${failure.reason} (${failure.detail})`,
          )
        }
        if (/^\s*\\?\}/.test(text)) {
          failures.push(
            `Q${questionIndex + 1} option ${optionIndex}: leading brace ${JSON.stringify(text)}`,
          )
        }
      })
    })

    assert.deepEqual(failures, [], failures.join('\n'))
  })

  it('produces four options for every MCQ body in the corpus', () => {
    const mcqBodies = EXTRACT_CORPUS_BODIES.filter((body) => body.includes('\\qquad'))
    assert.ok(mcqBodies.length >= 20, `expected MCQ corpus, got ${mcqBodies.length}`)

    for (const body of mcqBodies) {
      const { options } = deriveDisplay(body)
      assert.equal(
        options.length,
        4,
        `expected 4 options, got ${options.length} for ${body.slice(0, 80)}`,
      )
    }
  })
})

describe('render gate — valid fragments stay untouched', () => {
  for (const fragment of VALID_OPTION_FRAGMENTS) {
    it(`keeps ${fragment.slice(0, 40)}`, () => {
      const cleaned = sanitizeMcqFragment(fragment)
      assert.equal(cleaned, fragment)
      assert.equal(latexFragmentLooksDamaged(cleaned), false, cleaned)
      assertRenderable(cleaned, fragment)
    })
  }

  it('does not flag half-open intervals as truncated', () => {
    const options = VALID_OPTION_FRAGMENTS.map((text, index) => ({
      key: String.fromCharCode(65 + index),
      text,
    }))
    assert.equal(mcqOptionsLookTruncated(options), false)
  })
})

describe('render gate — continuity cases stem', () => {
  it('renders the mixed cases + dollar stem through KaTeX', () => {
    assertRenderable(CONTINUITY_CASES_STEM, 'continuity cases')
  })

  it('fails leftover bare cases if wrapping is skipped', () => {
    const leftover = leftoverMathInProse(String.raw`If f(x)=\begin{cases}a, & x<0\end{cases}`)
    assert.equal(leftover, 'leftover display environment in prose')
  })
})

describe('latexFragmentLooksDamaged', () => {
  for (const fragment of DAMAGED_FRAGMENTS) {
    it(`flags ${JSON.stringify(fragment)}`, () => {
      assert.equal(latexFragmentLooksDamaged(fragment), true, fragment)
    })
  }

  it('accepts clean fragments', () => {
    assert.equal(latexFragmentLooksDamaged(String.raw`-x \le -7`), false)
    assert.equal(latexFragmentLooksDamaged(String.raw`If \(x < 7\), then`), false)
    assert.equal(latexFragmentLooksDamaged(''), false)
  })
})
