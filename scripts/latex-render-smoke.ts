/**
 * End-to-end LaTeX smoke test over a real corrector extract.
 *
 * Walks every question through the full production path — corrector output ->
 * server MCQ parse -> storage render gate -> app card derivation -> KaTeX — and
 * reports any stem or option that would not render in the teacher UI.
 *
 * Usage:
 *   npm run test:latex-smoke -- [extract.json]
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import katex from 'katex'
import { formatMathText } from '../app/src/lib/format-math-text.ts'
import { tokenizeMathSegments } from '../app/src/lib/tokenize-math-segments.ts'
import {
  applyAssertionReasonOptions,
  extractMcqOptionsByLabelBoundaries,
  latexFragmentLooksDamaged,
  mcqBoundaryOptionsAreReliable,
  mcqOptionsLookTruncated,
  parseMcqBody,
  sanitizeMcqFragment,
  sanitizeMcqStem,
  stripLeadingQuestionNumber,
  stripMcqOptionsFromPrompt,
  type McqOption,
} from '../app/src/lib/worksheet/mcq-body-parser.ts'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const extractPath = process.argv[2]
  ? resolve(process.argv[2])
  : resolve(repoRoot, 'tmp/abhishekh-assignment1-extract.json')

if (!existsSync(extractPath)) {
  console.error(`extract not found: ${extractPath}`)
  console.error('Pass a corrector extract JSON: npm run test:latex-smoke -- path/to/extract.json')
  process.exit(1)
}

type CorrectorQuestion = {
  question?: string
  questionNumber?: string
  originalQuestionNumber?: string
}

/** Server: derive what would be stored (mirrors worksheet-extract.service). */
function deriveStored(raw: string, questionNumber?: string) {
  const assertionReason = applyAssertionReasonOptions(raw)
  const parsed = parseMcqBody(raw)

  let options: McqOption[] | undefined
  if (assertionReason) {
    options = assertionReason.options
  } else if ((parsed?.options.length ?? 0) >= 2 && !mcqOptionsLookTruncated(parsed!.options)) {
    options = parsed!.options
  } else {
    const boundary = extractMcqOptionsByLabelBoundaries(raw)
    options = mcqBoundaryOptionsAreReliable(boundary, raw) ? boundary : undefined
  }

  const stem = assertionReason?.stem?.trim()
    ? assertionReason.stem
    : parsed?.stem?.trim()
      ? parsed.stem
      : options
        ? stripMcqOptionsFromPrompt(raw, options)
        : raw

  return {
    body: sanitizeMcqStem(stripLeadingQuestionNumber(stem, questionNumber)),
    options: options?.map((option) => ({
      key: option.key,
      text: sanitizeMcqFragment(option.text),
    })),
  }
}

/** App: what MathText would actually hand to KaTeX. */
function renderFailure(fragment: string): string | null {
  if (!fragment.trim()) return null

  for (const token of tokenizeMathSegments(formatMathText(fragment, 'llm-math'))) {
    const inline = token.startsWith('\\(') && token.endsWith('\\)')
    const display = token.startsWith('\\[') && token.endsWith('\\]')
    if (inline || display) {
      try {
        katex.renderToString(token.slice(2, -2), {
          displayMode: display,
          throwOnError: true,
          strict: 'ignore',
        })
      } catch (error) {
        return (error as Error).message
      }
      continue
    }
    if (/\\\(|\\\)|\\\[|\\\]/.test(token)) return `leftover delimiter in prose: ${token}`
    if (/\\text\{/.test(token)) return `unclosed \\text{ in prose: ${token}`
  }

  if (latexFragmentLooksDamaged(fragment)) return 'fragment looks damaged'
  return null
}

const payload = JSON.parse(readFileSync(extractPath, 'utf8')) as {
  questions?: CorrectorQuestion[]
}
const questions = payload.questions ?? []
const failures: string[] = []
let optionCount = 0

for (const [index, question] of questions.entries()) {
  const raw = question.question ?? ''
  if (!raw.trim()) continue
  const label = question.originalQuestionNumber ?? question.questionNumber ?? String(index + 1)
  const stored = deriveStored(raw, label)

  const bodyFailure = renderFailure(stored.body)
  if (bodyFailure) failures.push(`Q${label} stem: ${bodyFailure}\n  -> ${stored.body}`)

  for (const option of stored.options ?? []) {
    optionCount += 1
    const failure = renderFailure(option.text)
    if (failure) failures.push(`Q${label} option ${option.key}: ${failure}\n  -> ${option.text}`)
    if (/^\s*\\?\}/.test(option.text)) {
      failures.push(`Q${label} option ${option.key}: leading stray brace\n  -> ${option.text}`)
    }
  }
}

console.log(`extract: ${extractPath}`)
console.log(`questions: ${questions.length}, options rendered: ${optionCount}`)
if (failures.length) {
  console.error(`\n${failures.length} render failure(s):\n`)
  for (const failure of failures) console.error(`  ${failure}`)
  process.exit(1)
}
console.log('all stems and options render through KaTeX')
