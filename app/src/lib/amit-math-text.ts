/** Remove LaTeX line breaks immediately before close delimiters (common LLM mistake). */
export function repairTrailingDelimiters(text: string): string {
  return text.replace(/\\+\)/g, '\\)').replace(/\\+\]/g, '\\]')
}

/** Fix invalid commands produced by OCR / extraction (e.g. \\log \\x). */
export function repairInvalidLatexCommands(text: string): string {
  return text
    .replace(/\\log\s*\\x\b/gi, '\\log x')
    .replace(/\\ln\s*\\x\b/gi, '\\ln x')
    .replace(/\\log\s+([a-zA-Z])\b/g, '\\log $1')
}

/** Close unclosed \\( blocks at end of a line. */
export function closeUnclosedInlineDelimiters(line: string): string {
  const trimmed = line.trimEnd()
  const openCount = (trimmed.match(/\\\(/g) ?? []).length
  const closeCount = (trimmed.match(/\\\)/g) ?? []).length
  if (openCount > closeCount) {
    return trimmed + '\\)'.repeat(openCount - closeCount)
  }
  return line
}

/** Strip trailing backslashes from math segment content. */
export function repairMathSegmentTrailingBackslashes(content: string): string {
  return content.replace(/\\+$/g, '').trimEnd()
}

/** Normalize OCR / JSON escaped delimiters before rendering. */
export function normalizeMathDelimiters(text: string): string {
  return repairInvalidLatexCommands(
    repairTrailingDelimiters(
      text
        .replace(/\\\\\(/g, '\\(')
        .replace(/\\\\\)/g, '\\)')
        .replace(/\\\\\[/g, '\\[')
        .replace(/\\\\\]/g, '\\]')
        // OCR exports sometimes preserve LaTeX alignment spacing outside an
        // aligned environment. It is invalid there and renders literally.
        .replace(/&\\[;,!]/g, ' ')
        // Treat a remaining double slash as an OCR line break. Delimiter escapes
        // were normalized above, so valid \( \) and \[ \] pairs are unaffected.
        .replace(/\\\\(?![()[\]])/g, '\n'),
    ),
  )
}

export type MathSegmentKind = 'text' | 'math'
export type MathSegmentDisplay = 'inline' | 'display'

export interface MathSegment {
  kind: MathSegmentKind
  content: string
  display?: MathSegmentDisplay
}

const LATEX_COMMAND_RE =
  /\\frac\{[^{}]+\}\{[^{}]+\}|\\sqrt\{[^{}]+\}|\\[a-zA-Z]+(?:\{[^{}]*\})*/g

/** Equation with =, including leading factors like (x-2)(x-3)=0 */
const EQUATION_RE =
  /(\([^)]+\)(?:\s*\([^)]+\))*\s*=\s*[0-9a-zA-Z^_{}()+\-*/.\s]+|[a-zA-Z0-9]+(?:\^[a-zA-Z0-9{}]+|_[a-zA-Z0-9{}]+)*(?:\s*[-+*/]\s*[a-zA-Z0-9]+(?:\^[a-zA-Z0-9{}]+|_[a-zA-Z0-9{}]+)*)+\s*=\s*[0-9a-zA-Z^_{}()+\-*/.\s]+)/g

/** Simple assignment e.g. y = x^2 or y = 4 */
const ASSIGNMENT_RE =
  /\b([a-zA-Z][a-zA-Z0-9]*)\s*=\s*([0-9a-zA-Z^_{}()+\-*/.\\]+(?:\s*[\+\-\*/^]\s*[0-9a-zA-Z^_{}()+\-*/.\\]+)*)/g

/** Simple power expression without = e.g. x^2 or t^2 + 1 */
const POWER_EXPR_RE =
  /\b([a-zA-Z0-9]+(?:\^[a-zA-Z0-9{}]+|_[a-zA-Z0-9{}]+)+(?:\s*[-+*/]\s*[a-zA-Z0-9]+(?:\^[a-zA-Z0-9{}]+|_[a-zA-Z0-9{}]+)*)*)\b/g

const NESTED_EXP_RE = /([a-zA-Z0-9]+)\^\(([^)]+)\)/g
const SQRT_PAREN_RE = /sqrt\s*\(\s*([^)]+)\s*\)/gi
const SQRT_UNICODE_RE = /√\s*\(?\s*([^)\s;,]+)\s*\)?/g
const BARE_FRAC_RE =
  /((?:\\?[a-zA-Z]+(?:\{[^}]*\}|[x0-9])?|[0-9]+(?:\^[0-9{}]+)?)(?:\+(?:\\?[a-zA-Z]+|[0-9]+))*)\s*\/\s*((?:\\?[a-zA-Z]+(?:\{[^}]*\}|[x0-9])?|[0-9]+(?:\^[0-9{}]+)?)(?:\+(?:\\?[a-zA-Z]+|[0-9]+))*)/g
const BARE_TRIG_RE = /\b(sin|cos|tan|cot|sec|cosec|csc)\s*(\(|([a-zA-Z]))/gi
const STRAY_TEXT_BRACE_RE = /\\text\{([^{}]*)\}\s*\}/g
const MCQ_TEXT_LABEL_RE = /\\text\{[a-dA-D]\}/
const MCQ_PAREN_LABEL_RE = /\([a-dA-D]\)/gi
const DOLLAR_INLINE_RE = /(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g
const TRIG_N_RE = /\b(sin|cos|tan|cot|sec|cosec|csc)\s+n\b/gi
const TRIG_PI_WORD_RE = /\b(sin|cos|tan|cot|sec|cosec|csc)\s+pi\b/gi
const LOG_MISREAD_RE = /\b(?:1og|10g|l0g)\b/gi

const DELIMITER_PATTERNS: Array<{
  open: string
  close: string
  display: MathSegmentDisplay
}> = [
  { open: '$$', close: '$$', display: 'display' },
  { open: '\\[', close: '\\]', display: 'display' },
  { open: '\\(', close: '\\)', display: 'inline' },
  { open: '$', close: '$', display: 'inline' },
]

function alreadyWrapped(line: string, start: number, end: number): boolean {
  const before = line.slice(Math.max(0, start - 2), start)
  const after = line.slice(end, end + 2)
  return (
    before.endsWith('\\(') ||
    before.endsWith('$') ||
    after.startsWith('\\)') ||
    after.startsWith('$')
  )
}

function isRhsOfAssignment(line: string, offset: number): boolean {
  const before = line.slice(Math.max(0, offset - 8), offset)
  return /=\s*$/.test(before)
}

function stripTrailingPunctuation(value: string): string {
  return value.replace(/[.,;:]+$/, '')
}

function wrapSegment(
  line: string,
  re: RegExp,
  options?: { skipPowerAfterEquals?: boolean },
): string {
  return line.replace(re, (match, ...args) => {
    const offset = args[args.length - 2] as number
    if (alreadyWrapped(line, offset, offset + match.length)) return match
    if (options?.skipPowerAfterEquals && isRhsOfAssignment(line, offset)) {
      return match
    }
    if (!/[\\^_$=+\-*/0-9]/.test(match)) return match
    const trimmed = match.trim()
    const core = stripTrailingPunctuation(trimmed)
    const suffix = trimmed.slice(core.length)
    return `\\(${core}\\)${suffix}`
  })
}

function isMostlyMathLine(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) return false
  const proseStopWords = /\b(and|or|if|the|then|that|with|from|into|over|also|meet|find|prove|show|area|where|bounded|curve|line)\b/i
  if (proseStopWords.test(trimmed)) return false
  const words = trimmed.match(/\b[a-zA-Z]{4,}\b/g) ?? []
  const allowed = new Set([
    'sin',
    'cos',
    'tan',
    'cot',
    'sec',
    'cosec',
    'log',
    'lim',
    'sqrt',
    'frac',
    'text',
    'therefore',
    'hence',
    'left',
    'right',
  ])
  const prose = words.filter((w) => !allowed.has(w.toLowerCase()))
  return prose.length === 0 && /[\\^_$=+\-*/0-9]/.test(trimmed)
}

/** Tokenize a line into alternating plain-text and delimited math segments. */
export function splitMathSegments(line: string): MathSegment[] {
  const segments: MathSegment[] = []
  let cursor = 0

  while (cursor < line.length) {
    let nextMathStart = -1
    let matchedPattern: (typeof DELIMITER_PATTERNS)[number] | null = null

    for (const pattern of DELIMITER_PATTERNS) {
      const pos = line.indexOf(pattern.open, cursor)
      if (pos === -1) continue
      if (
        nextMathStart === -1 ||
        pos < nextMathStart ||
        (pos === nextMathStart &&
          pattern.open.length > (matchedPattern?.open.length ?? 0))
      ) {
        nextMathStart = pos
        matchedPattern = pattern
      }
    }

    if (nextMathStart === -1 || !matchedPattern) {
      const tail = line.slice(cursor)
      if (tail) segments.push({ kind: 'text', content: tail })
      break
    }

    if (nextMathStart > cursor) {
      segments.push({ kind: 'text', content: line.slice(cursor, nextMathStart) })
    }

    const openEnd = nextMathStart + matchedPattern.open.length
    const closeIndex = line.indexOf(matchedPattern.close, openEnd)
    if (closeIndex === -1) {
      segments.push({ kind: 'text', content: line.slice(nextMathStart) })
      break
    }

    segments.push({
      kind: 'math',
      content: line.slice(openEnd, closeIndex),
      display: matchedPattern.display,
    })
    cursor = closeIndex + matchedPattern.close.length
  }

  if (segments.length === 0 && line) {
    segments.push({ kind: 'text', content: line })
  }

  return segments
}

function repairNestedExponents(line: string): string {
  return line.replace(NESTED_EXP_RE, (_match, base: string, inner: string) => {
    const innerFixed = inner.replace(/\^(\w+)/g, '^{$1}')
    return `${base}^{${innerFixed}}`
  })
}

function repairSqrtNotation(line: string): string {
  return line
    .replace(SQRT_PAREN_RE, (_match, inner: string) => `\\sqrt{${inner.trim()}}`)
    .replace(SQRT_UNICODE_RE, (_match, inner: string) => `\\sqrt{${inner.trim()}}`)
}

function repairBareFractions(line: string): string {
  if (line.includes('\\frac')) return line
  let result = line.replace(
    /\(([^)]+)\)\s*\/\s*([a-zA-Z0-9\\^_{}\s]+)/g,
    (_match, num: string, den: string) => `\\frac{(${num})}{${den.trim()}}`,
  )
  return result.replace(BARE_FRAC_RE, (_match, num: string, den: string) => {
    return `\\frac{${num.trim()}}{${den.trim()}}`
  })
}

function repairBareTrig(line: string): string {
  return line.replace(BARE_TRIG_RE, (_match, fn: string, group: string, letter: string) => {
    if (group === '(') return `\\${fn.toLowerCase()}(`
    return `\\${fn.toLowerCase()} ${letter}`
  })
}

function repairMathSymbols(line: string): string {
  let result = line
  if (result.includes('π')) {
    result = result.replace(/π/g, '\\pi')
  }
  result = result.replace(TRIG_N_RE, (_m, fn: string) => `${fn} \\pi`)
  result = result.replace(TRIG_PI_WORD_RE, (_m, fn: string) => `${fn} \\pi`)
  result = result.replace(LOG_MISREAD_RE, 'log')
  return result
}

/** Normalize $...$ inline delimiters to \\(...\\). */
export function normalizeDollarDelimiters(line: string): string {
  return line.replace(DOLLAR_INLINE_RE, (_match, inner: string) => `\\(${inner.trim()}\\)`)
}

function removeExtraClosingBraces(line: string): string {
  let depth = 0
  let result = ''
  for (const ch of line) {
    if (ch === '{') {
      depth += 1
      result += ch
      continue
    }
    if (ch === '}') {
      if (depth === 0) continue
      depth -= 1
      result += ch
      continue
    }
    result += ch
  }
  return result
}

function balanceBraces(line: string): string {
  let depth = 0
  for (const ch of line) {
    if (ch === '{') depth += 1
    if (ch === '}') depth -= 1
  }
  if (depth > 0) {
    return line + '}'.repeat(depth)
  }
  return line
}

/** OCR often emits \\text{a} } with a stray closing brace. */
export function repairStrayTextBraces(line: string): string {
  return line.replace(STRAY_TEXT_BRACE_RE, (_match, inner: string) => `\\text{${inner}}`)
}

function looksLikeMcqRow(content: string): boolean {
  if (MCQ_TEXT_LABEL_RE.test(content)) return true
  const parenLabels = content.match(MCQ_PAREN_LABEL_RE) ?? []
  return parenLabels.length >= 2
}

function splitMcqParts(content: string): string[] | null {
  const trimmed = content.trim()
  if (!looksLikeMcqRow(trimmed)) return null

  if (trimmed.includes('\\qquad')) {
    const parts = trimmed
      .split(/\\qquad+/)
      .map((part) => part.trim())
      .filter(Boolean)
    if (parts.length >= 2) return parts
  }

  const parenParts = trimmed.split(/\s+(?=\([a-dA-D]\)\s)/).filter(Boolean)
  if (parenParts.length >= 2) return parenParts

  const textParts = trimmed.split(/\s+(?=\\text\{[a-dA-D]\})/).filter(Boolean)
  if (textParts.length >= 2) return textParts

  return null
}

/**
 * MCQ option rows are often one big math block; split so each option
 * renders independently and one bad segment does not break the whole line.
 */
export function repairMcqOptionsLine(line: string): string {
  const parts = splitMcqParts(line)
  if (!parts) return repairStrayTextBraces(line)
  return parts.map((part) => `\\(${repairStrayTextBraces(part.trim())}\\)`).join(' \\qquad ')
}

/** Repairs inside an existing math segment (content without delimiters). */
export function repairMathSegment(content: string): string {
  if (!content.trim()) return content
  let result = repairMathSegmentTrailingBackslashes(content)
  result = repairStrayTextBraces(result)
  result = repairMathSymbols(result)
  result = repairNestedExponents(result)
  result = repairSqrtNotation(result)
  result = repairBareFractions(result)
  result = repairBareTrig(result)
  result = removeExtraClosingBraces(result)
  result = balanceBraces(result)
  return result
}

/** Apply deterministic math repairs before delimiter wrapping. */
export function repairMathNotation(line: string): string {
  if (!line.trim()) return line
  let result = normalizeDollarDelimiters(line)
  result = repairStrayTextBraces(result)
  result = repairMcqOptionsLine(result)
  result = repairMathSymbols(result)
  result = repairNestedExponents(result)
  result = repairSqrtNotation(result)
  result = repairBareFractions(result)
  result = repairBareTrig(result)
  result = removeExtraClosingBraces(result)
  result = balanceBraces(result)
  return result
}

function wrapBareMathInTextSegment(text: string): string {
  if (!text.trim()) return text

  const repaired = repairMathNotation(text)

  if (/\\\(|\\\[/.test(repaired)) {
    return repaired
  }

  if (isMostlyMathLine(repaired)) {
    return `\\(${repaired.trim()}\\)`
  }

  let result = wrapSegment(repaired, ASSIGNMENT_RE)
  result = wrapSegment(result, EQUATION_RE)
  result = wrapSegment(result, LATEX_COMMAND_RE)
  result = wrapSegment(result, POWER_EXPR_RE, { skipPowerAfterEquals: true })
  return result
}

function segmentToDelimitedString(segment: MathSegment): string {
  if (segment.kind === 'text') {
    return wrapBareMathInTextSegment(segment.content)
  }

  const repaired = repairMathSegment(segment.content)
  const mcqSplit = repairMcqOptionsLine(repaired)
  if (mcqSplit !== repaired && mcqSplit.includes('\\(')) {
    return mcqSplit
  }

  if (segment.display === 'display') {
    return `\\[${repaired}\\]`
  }
  return `\\(${repaired}\\)`
}

/** Wrap bare math in a single line with \\( ... \\) for auto-render. */
export function wrapBareMathInLine(line: string): string {
  if (!line.trim()) return line

  const normalized = normalizeDollarDelimiters(line)
  const segments = splitMathSegments(normalized)
  if (segments.length === 1 && segments[0].kind === 'text') {
    return wrapBareMathInTextSegment(segments[0].content)
  }

  return segments.map(segmentToDelimitedString).join('')
}

export function prepareMathText(
  text: string,
  mode: 'inline' | 'block' | 'auto' | 'raw' = 'auto',
): string {
  const normalized = normalizeMathDelimiters(text)
  if (mode === 'raw') {
    return repairMathNotation(normalized)
  }
  const lines = normalized.split('\n')

  return lines
    .map((line) => {
      const closed = closeUnclosedInlineDelimiters(line)
      const wrapped = wrapBareMathInLine(closed)
      if (mode === 'block' && wrapped === closed && isPureMathLine(closed)) {
        return `\\[${repairMathNotation(closed.trim())}\\]`
      }
      return wrapped
    })
    .join('\n')
}

/** Extract math segments from prepared text for KaTeX validation. */
export function extractPreparedMathSegments(prepared: string): Array<{
  content: string
  display: boolean
}> {
  const segments: Array<{ content: string; display: boolean }> = []
  const lines = prepared.split('\n')

  for (const line of lines) {
    for (const segment of splitMathSegments(line)) {
      if (segment.kind === 'math') {
        segments.push({
          content: repairMathSegment(segment.content),
          display: segment.display === 'display',
        })
      } else {
        const inlineMatches = segment.content.matchAll(/\\\(([^]*?)\\\)/g)
        for (const match of inlineMatches) {
          segments.push({ content: match[1], display: false })
        }
      }
    }
  }

  return segments
}

function isPureMathLine(line: string): boolean {
  return isMostlyMathLine(line)
}
