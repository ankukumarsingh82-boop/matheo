import { takeDelimited } from './tokenize-math-segments.ts'

/** Remove LaTeX line breaks immediately before close delimiters (common LLM mistake). */
export function repairTrailingDelimiters(text: string): string {
  return text.replace(/\\+\)/g, '\\)').replace(/\\+\]/g, '\\]')
}

/**
 * Unwrap redundant nested math wrappers from LLM solve output, e.g.
 * `\[ \(y=...\) \]` → `\[ y=... \]` and `\( \(...\) \)` → `\( ... \)`.
 * Uses depth-aware scans so inner nested `\(` does not truncate the peel.
 */
export function unwrapNestedMathWrappers(text: string): string {
  let result = text
  let guard = 0
  while (guard < 8) {
    guard += 1
    const next = unwrapNestedMathWrappersOnce(result)
    if (next === result) break
    result = next
  }
  return result
}

function unwrapNestedMathWrappersOnce(text: string): string {
  let i = 0
  let out = ''

  while (i < text.length) {
    if (text.startsWith('\\[', i)) {
      const span = takeDelimited(text, i, '\\[', '\\]')
      if (span) {
        const core = text.slice(i + 2, span.end - 2)
        const trimmed = core.trim()
        if (trimmed.startsWith('\\(')) {
          const inner = takeDelimited(trimmed, 0, '\\(', '\\)')
          if (inner && inner.end === trimmed.length) {
            const lead = core.match(/^\s*/)?.[0] ?? ''
            const trail = core.match(/\s*$/)?.[0] ?? ''
            const body = trimmed.slice(2, inner.end - 2)
            out += `\\[${lead}${body}${trail}\\]`
            i = span.end
            continue
          }
        }
        out += span.text
        i = span.end
        continue
      }
    }

    if (text.startsWith('\\(', i)) {
      const span = takeDelimited(text, i, '\\(', '\\)')
      if (span) {
        const core = text.slice(i + 2, span.end - 2)
        const trimmed = core.trim()
        if (trimmed.startsWith('\\(')) {
          const inner = takeDelimited(trimmed, 0, '\\(', '\\)')
          if (inner && inner.end === trimmed.length) {
            const lead = core.match(/^\s*/)?.[0] ?? ''
            const trail = core.match(/\s*$/)?.[0] ?? ''
            const body = trimmed.slice(2, inner.end - 2)
            out += `\\(${lead}${body}${trail}\\)`
            i = span.end
            continue
          }
        }
        out += span.text
        i = span.end
        continue
      }
    }

    out += text[i]
    i += 1
  }

  return out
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

/** Remove excess \\) / \\] when close count exceeds open count. */
export function stripExcessClosingDelimiters(line: string): string {
  let result = line
  for (const [open, close] of [
    ['\\(', '\\)'],
    ['\\[', '\\]'],
  ] as const) {
    let openCount = (result.split(open).length - 1)
    let closeCount = (result.split(close).length - 1)
    while (closeCount > openCount) {
      const idx = result.lastIndexOf(close)
      if (idx === -1) break
      result = result.slice(0, idx) + result.slice(idx + close.length)
      closeCount -= 1
    }
  }
  return result
}

/** Balance inline/display delimiters: add missing closes, strip extras. */
export function balanceMathDelimiters(line: string): string {
  return stripExcessClosingDelimiters(closeUnclosedInlineDelimiters(line))
}

/** Strip trailing backslashes from math segment content. */
export function repairMathSegmentTrailingBackslashes(content: string): string {
  return content.replace(/\\+$/g, '').trimEnd()
}

/**
 * Convert calculus shorthand into \\frac form.
 * Handles dx/dt, d/dt(expr), and d(expr)/dt. Does not touch chain/power or and/or.
 */
export function repairDerivativeShorthands(text: string): string {
  return text
    .replace(/\\{1,2}d([a-zA-Z])\s*\/\s*d([a-zA-Z])/g, '\\frac{d$1}{d$2}')
    .replace(/\bd([a-zA-Z])\s*\/\s*d([a-zA-Z])\b/g, '\\frac{d$1}{d$2}')
    // d/dt(cos t) or d/dt (sin t)
    .replace(/\bd\s*\/\s*d([a-zA-Z])\s*\(([^)]+)\)/g, '\\frac{d}{d$1}($2)')
    // d(cos t)/dt
    .replace(/\bd\s*\(([^)]+)\)\s*\/\s*d([a-zA-Z])\b/g, '\\frac{d($1)}{d$2}')
}

/** Normalize OCR / JSON escaped delimiters before rendering. */
export function normalizeMathDelimiters(text: string): string {
  const withDelimiters = text
    .replace(/\\\\\(/g, '\\(')
    .replace(/\\\\\)/g, '\\)')
    .replace(/\\\\\[/g, '\\[')
    .replace(/\\\\\]/g, '\\]')
    // OCR exports sometimes preserve LaTeX alignment spacing outside an
    // aligned environment. It is invalid there and renders literally.
    .replace(/&\\[;,!]/g, ' ')

  // Repair \\dy/dx before turning remaining \\ into newlines.
  const withDerivatives = repairDerivativeShorthands(withDelimiters)

  return repairInvalidLatexCommands(
    repairTrailingDelimiters(
      withDerivatives
        // Treat a remaining double slash as an OCR line break. Delimiter escapes
        // were normalized above, so valid \( \) and \[ \] pairs are unaffected.
        .replace(/\\\\(?![()[\]])/g, '\n'),
    ),
  )
    // Solver write-ups often end a prose line with a lone LaTeX `\` line-break.
    // That is not a command (`\frac`, `\(`) and would otherwise render as a
    // literal backslash and trick prose wrapping into math ("weget").
    .replace(/(^|\s)\\(?=\s|$)/gm, '$1')
}

export type MathSegmentKind = 'text' | 'math'
export type MathSegmentDisplay = 'inline' | 'display'

export interface MathSegment {
  kind: MathSegmentKind
  content: string
  display?: MathSegmentDisplay
}

/** Contiguous math span that starts at a LaTeX command (optional short coeff / assignment). */
const LATEX_CMD_FOR_WRAP_RE =
  /\\frac\{(?:[^{}]|\{[^{}]*\})+\}\{(?:[^{}]|\{[^{}]*\})+\}|\\sqrt\{(?:[^{}]|\{[^{}]*\})+\}|\\[a-zA-Z]+(?:\^[a-zA-Z0-9{}]+)?(?:\{[^{}]*\})*[a-zA-Z]?/g

/** Equation with =, including leading factors like (x-2)(x-3)=0 */
const EQUATION_RE =
  /(\([^)]+\)(?:\s*\([^)]+\))*\s*=\s*[0-9a-zA-Z^_{}()+\-*/.\\]+(?:\s*[-+*/]\s*[0-9a-zA-Z^_{}()+\-*/.\\]+)*|[a-zA-Z0-9]+(?:\^[a-zA-Z0-9{}]+|_[a-zA-Z0-9{}]+)*(?:\s*[-+*/]\s*[a-zA-Z0-9]+(?:\^[a-zA-Z0-9{}]+|_[a-zA-Z0-9{}]+)*)+\s*=\s*[0-9a-zA-Z^_{}()+\-*/.\\]+(?:\s*[-+*/]\s*[0-9a-zA-Z^_{}()+\-*/.\\]+)*)/g

/** Simple assignment e.g. y = x^2 or y = 4 (stop at sentence punctuation). */
const ASSIGNMENT_RE =
  /\b([a-zA-Z][a-zA-Z0-9]*)\s*=\s*([0-9a-zA-Z^_{}()+\-*/\\]+(?:\s*[\+\-\*/^]\s*[0-9a-zA-Z^_{}()+\-*/\\]+)*)/g

/** Simple power expression without = e.g. x^2 or t^2 + 1 */
const POWER_EXPR_RE =
  /(?<!\\)\b([a-zA-Z0-9]+(?:\^[a-zA-Z0-9{}]+|_[a-zA-Z0-9{}]+)+(?:\s*[-+*/]\s*[a-zA-Z0-9]+(?:\^[a-zA-Z0-9{}]+|_[a-zA-Z0-9{}]+)*)*)\b/g

const NESTED_EXP_RE = /([a-zA-Z0-9]+)\^\(([^)]+)\)/g
const SQRT_PAREN_RE = /sqrt\s*\(\s*([^)]+)\s*\)/gi
const SQRT_UNICODE_RE = /√\s*\(?\s*([^)\s;,]+)\s*\)?/g
const BARE_FRAC_RE =
  /((?:[0-9]*\\[a-zA-Z]+(?:\{[^}]*\})?|[0-9]+(?:\^[0-9{}]+)?|\\?[a-zA-Z]+(?:\{[^}]*\}|[x0-9])?)(?:\+(?:[0-9]*\\[a-zA-Z]+|[0-9]+|\\?[a-zA-Z]+))*)\s*\/\s*((?:[0-9]*\\[a-zA-Z]+(?:\{[^}]*\})?|[0-9]+(?:\^[0-9{}]+)?|\\?[a-zA-Z]+(?:\{[^}]*\}|[x0-9])?)(?:\+(?:[0-9]*\\[a-zA-Z]+|[0-9]+|\\?[a-zA-Z]+))*)/g
// Function name must not prefix a longer word ("sine", "second"); argument
// letter must not start a longer word. Keeps "tan t" while leaving "tangent".
const BARE_TRIG_RE =
  /(?<!\\)\b(sin|cos|tan|cot|sec|cosec|csc)(?![a-zA-Z])\s*(\(|([a-zA-Z])(?![a-zA-Z]))/gi
const STRAY_TEXT_BRACE_RE = /\\text\{([^{}]*)\}\s*\}/g
const MCQ_TEXT_LABEL_RE = /\\text\{[a-dA-D]\}/
const MCQ_PAREN_LABEL_RE = /\([a-dA-D]\)/gi
const DOLLAR_INLINE_RE = /(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g
const TRIG_N_RE = /(?<!\\)\b(sin|cos|tan|cot|sec|cosec|csc)\s+n\b/gi
const TRIG_PI_WORD_RE = /(?<!\\)\b(sin|cos|tan|cot|sec|cosec|csc)\s+pi\b/gi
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
      // Prefer earlier opens; at the same index prefer longer ($$ over $).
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
    const useDepth =
      matchedPattern.open === '\\[' || matchedPattern.open === '\\('

    if (useDepth) {
      const span = takeDelimited(
        line,
        nextMathStart,
        matchedPattern.open,
        matchedPattern.close,
      )
      if (!span) {
        segments.push({ kind: 'text', content: line.slice(nextMathStart) })
        break
      }
      segments.push({
        kind: 'math',
        content: line.slice(openEnd, span.end - matchedPattern.close.length),
        display: matchedPattern.display,
      })
      cursor = span.end
      continue
    }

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

/** Skip word/word slashes like "chain/power"; require math-ish tokens (Python parity). */
function looksLikeMathFracPart(part: string): boolean {
  return /[\\^0-9]/.test(part)
}

function repairBareFractions(line: string): string {
  // Do not early-return when \\frac already exists — still convert remaining
  // bare ratios like 3\\pi/4 on the same line as \\frac{dy}{dx}.
  let result = line.replace(
    /\(([^)]+)\)\s*\/\s*([a-zA-Z0-9\\^_{}\s]+)/g,
    (match, num: string, den: string) => {
      if (num.includes('\\frac') || den.includes('\\frac')) return match
      if (!looksLikeMathFracPart(num) && !looksLikeMathFracPart(den)) return match
      return `\\frac{(${num})}{${den.trim()}}`
    },
  )
  return result.replace(BARE_FRAC_RE, (match, num: string, den: string) => {
    if (num.includes('\\frac') || den.includes('\\frac')) return match
    if (!looksLikeMathFracPart(`${num}${den}`)) return match
    return `\\frac{${num.trim()}}{${den.trim()}}`
  })
}

function repairBareTrig(line: string): string {
  return line.replace(BARE_TRIG_RE, (match, fn: string, group: string, letter: string) => {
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
 * renders independently. Wrap option math only — leave stem/labels outside.
 */
export function repairMcqOptionsLine(line: string): string {
  const flattenNested = (part: string): string => {
    let trimmed = part.trim()
    for (let i = 0; i < 6; i += 1) {
      if (trimmed.startsWith('\\(') && trimmed.endsWith('\\)')) {
        const inner = trimmed.slice(2, -2).trim()
        if (inner === trimmed) break
        trimmed = inner
        continue
      }
      break
    }
    return trimmed
  }

  let content = line.trim()
  if (content.startsWith('\\(') && content.endsWith('\\)')) {
    const inner = content.slice(2, -2)
    if (!/\\\(|\\\)/.test(inner)) {
      content = inner.trim()
    }
  }
  const parts = splitMcqParts(content) ?? splitMcqParts(line)
  if (!parts) return repairStrayTextBraces(line)

  const wrapPart = (part: string): string => {
    const cleaned = repairStrayTextBraces(flattenNested(part))
    if (!cleaned) return cleaned
    if (cleaned.startsWith('\\(') && cleaned.endsWith('\\)')) return cleaned

    const match = cleaned.match(
      /^(?<stem>.*?)(?<label>\([a-dA-D]\)|[a-dA-D]\)|\\text\{[a-dA-D]\})\s*(?<math>.*)$/s,
    )
    if (!match?.groups) return `\\(${cleaned}\\)`

    const stem = (match.groups.stem ?? '').trim()
    const label = match.groups.label
    const math = flattenNested(match.groups.math ?? '')
    if (!math) {
      return `${stem ? `${stem} ` : ''}${label}`.trim()
    }
    const wrapped =
      math.startsWith('\\(') && math.endsWith('\\)') ? math : `\\(${math}\\)`
    return `${stem ? `${stem} ` : ''}${label} ${wrapped}`.trim()
  }

  return parts.map(wrapPart).join(' \\qquad ')
}

/**
 * Strip `\(`/`\)`/`\[`/`\]` that LLM nesting left inside an already-open
 * math span. Those tokens are delimiters, not KaTeX math commands.
 */
export function stripInnerMathDelimiters(content: string): string {
  return content
    .replace(/\\\(/g, '')
    .replace(/\\\)/g, '')
    .replace(/\\\[/g, '')
    .replace(/\\\]/g, '')
}

function lineHasMathDelimiters(line: string): boolean {
  return /\\\(|\\\[|\$\$|(?<![\\$])\$(?!\$)/.test(line)
}

/** Repairs inside an existing math segment (content without delimiters). */
export function repairMathSegment(content: string): string {
  if (!content.trim()) return content
  let result = stripInnerMathDelimiters(content)
  result = repairMathSegmentTrailingBackslashes(result)
  result = repairStrayTextBraces(result)
  result = repairMathSymbols(result)
  result = repairNestedExponents(result)
  result = repairSqrtNotation(result)
  result = repairBareFractions(result)
  result = repairBareTrig(result)
  result = repairDerivativeShorthands(result)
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
  result = repairDerivativeShorthands(result)
  result = removeExtraClosingBraces(result)
  result = balanceBraces(result)
  return result
}

/**
 * Wrap contiguous plain-text spans that still contain LaTeX commands
 * as a single math block (avoids \(\\cos\)^{3} style splits).
 * Expands around each command through math tokens only — never into English words.
 */
function wrapBareCommandsInPlainText(text: string): string {
  if (!/\\[a-zA-Z]/.test(text)) return text

  const intervals: Array<[number, number]> = []
  const cmdRe = new RegExp(LATEX_CMD_FOR_WRAP_RE.source, 'g')
  let match: RegExpExecArray | null
  while ((match = cmdRe.exec(text)) !== null) {
    let start = match.index
    let end = match.index + match[0].length

    // Expand left through operators, digits, spaces, and a single-letter coeff
    // only when preceded by = / operator / start (not the tail of an English word).
    while (start > 0) {
      const prev = text[start - 1]
      if (/[0-9+\-*=().,]/.test(prev)) {
        start -= 1
        continue
      }
      if (prev === ' ') {
        start -= 1
        continue
      }
      if (/[a-zA-Z]/.test(prev)) {
        const before = text[start - 2]
        if (
          start >= 1 &&
          (start === 1 || before === undefined || /[=\s(+\-*,0-9]/.test(before ?? ''))
        ) {
          // single-letter coeff like a\cos or (= a\cos)
          let letterStart = start - 1
          while (letterStart > 0 && /[a-zA-Z]/.test(text[letterStart - 1])) {
            letterStart -= 1
          }
          // Only absorb one letter (coeff), not a whole word
          if (start - letterStart === 1) {
            start = letterStart
            continue
          }
        }
      }
      break
    }

    // Trim leading spaces absorbed while expanding
    while (start < end && text[start] === ' ') start += 1

    // Expand right through operators, digits, spaces, single-letter vars
    while (end < text.length) {
      const next = text[end]
      if (/[0-9+\-*=()]/.test(next)) {
        end += 1
        continue
      }
      if (/[.,;:]/.test(next)) {
        // Keep punctuation only when more math follows immediately
        if (end + 1 < text.length && /[0-9\\a-zA-Z)]/.test(text[end + 1])) {
          end += 1
          continue
        }
        break
      }
      if (next === ' ') {
        const rest = text.slice(end + 1)
        // space + single-letter variable (e.g. "\cos^{3} t")
        if (/^[a-zA-Z](?![a-zA-Z])/.test(rest)) {
          end += 2
          continue
        }
        if (/^(\\|[0-9]|[+\-*=()])/.test(rest)) {
          end += 1
          continue
        }
        break
      }
      if (/[a-zA-Z]/.test(next)) {
        if (end + 1 < text.length && /[a-zA-Z]/.test(text[end + 1])) break
        end += 1
        continue
      }
      break
    }

    intervals.push([start, end])
  }

  if (intervals.length === 0) return text

  // Merge overlapping/adjacent intervals
  intervals.sort((a, b) => a[0] - b[0])
  const merged: Array<[number, number]> = [intervals[0]]
  for (let i = 1; i < intervals.length; i += 1) {
    const prev = merged[merged.length - 1]
    const cur = intervals[i]
    if (cur[0] <= prev[1] + 1) {
      prev[1] = Math.max(prev[1], cur[1])
    } else {
      merged.push(cur)
    }
  }

  // Also merge intervals separated only by operators/spaces (e.g. = ·)
  const tightlyMerged: Array<[number, number]> = [merged[0]]
  for (let i = 1; i < merged.length; i += 1) {
    const prev = tightlyMerged[tightlyMerged.length - 1]
    const cur = merged[i]
    const gap = text.slice(prev[1], cur[0])
    if (/^[\s+\-*=().,]*$/.test(gap)) {
      prev[1] = cur[1]
    } else {
      tightlyMerged.push(cur)
    }
  }

  let result = ''
  let cursor = 0
  for (const [start, end] of tightlyMerged) {
    result += text.slice(cursor, start)
    if (alreadyWrapped(text, start, end)) {
      result += text.slice(start, end)
    } else {
      const raw = text.slice(start, end)
      const core = raw.trim()
      const leading = raw.match(/^\s*/)?.[0] ?? ''
      const trailing = raw.match(/\s*$/)?.[0] ?? ''
      result += core ? `${leading}\\(${core}\\)${trailing}` : raw
    }
    cursor = end
  }
  result += text.slice(cursor)
  return result
}

function mapTextSegments(line: string, fn: (text: string) => string): string {
  return splitMathSegments(line)
    .map((segment) => {
      if (segment.kind === 'math') {
        return segment.display === 'display'
          ? `\\[${segment.content}\\]`
          : `\\(${segment.content}\\)`
      }
      return fn(segment.content)
    })
    .join('')
}

function wrapBareProseChunk(text: string): string {
  if (!text.trim()) return text
  if (isMostlyMathLine(text)) {
    return `\\(${text.trim()}\\)`
  }

  // Wrap latex-bearing spans first so POWER/ASSIGN cannot split inside \sin^{2}t.
  let result = wrapBareCommandsInPlainText(text)
  result = mapTextSegments(result, (plain) => {
    let chunk = wrapSegment(plain, ASSIGNMENT_RE)
    chunk = mapTextSegments(chunk, (inner) => {
      let next = wrapSegment(inner, EQUATION_RE)
      next = mapTextSegments(next, (leaf) =>
        wrapSegment(leaf, POWER_EXPR_RE, { skipPowerAfterEquals: true }),
      )
      return next
    })
    return chunk
  })
  return result
}

function wrapProseMath(repaired: string): string {
  return mapTextSegments(repaired, wrapBareProseChunk)
}

function wrapBareMathInTextSegment(text: string): string {
  if (!text.trim()) return text

  const repaired = repairMathNotation(text)
  return wrapProseMath(repaired)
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
  const normalized = unwrapNestedMathWrappers(normalizeMathDelimiters(text))
  if (mode === 'raw') {
    return repairMathNotation(normalized)
  }
  const lines = normalized.split('\n')

  return lines
    .map((line) => {
      const closed = balanceMathDelimiters(line)
      const wrapped = wrapBareMathInLine(closed)
      const balanced = unwrapNestedMathWrappers(balanceMathDelimiters(wrapped))
      // Never wrap a line that already has delimiters — nested \[ \( ... \) \]
      // breaks KaTeX auto-render (Can't use function '\(' in math mode).
      if (
        mode === 'block' &&
        balanced === closed &&
        isPureMathLine(closed) &&
        !lineHasMathDelimiters(closed)
      ) {
        return `\\[${repairMathNotation(closed.trim())}\\]`
      }
      return balanced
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
