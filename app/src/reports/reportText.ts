/**
 * TeX command -> Unicode symbol. Matched on a command boundary so `\le` never
 * eats the start of `\left` and `\in` never eats `\infty`; without the symbols
 * an unrenderable inequality would silently lose its operator.
 */
const GREEK_REPLACEMENTS: Array<[string, string]> = [
  ['\\pi', 'π'],
  ['\\theta', 'θ'],
  ['\\alpha', 'α'],
  ['\\beta', 'β'],
  ['\\gamma', 'γ'],
  ['\\delta', 'δ'],
  ['\\lambda', 'λ'],
  ['\\mu', 'μ'],
  ['\\sigma', 'σ'],
  ['\\infty', '∞'],
  ['\\leq', '≤'],
  ['\\geq', '≥'],
  ['\\le', '≤'],
  ['\\ge', '≥'],
  ['\\neq', '≠'],
  ['\\ne', '≠'],
  ['\\approx', '≈'],
  ['\\notin', '∉'],
  ['\\in', '∈'],
  ['\\cup', '∪'],
  ['\\cap', '∩'],
  ['\\subseteq', '⊆'],
  ['\\subset', '⊂'],
  ['\\pm', '±'],
  ['\\div', '÷'],
  ['\\cdot', '·'],
  ['\\times', '×'],
  ['\\rightarrow', '→'],
  ['\\Rightarrow', '⇒'],
  ['\\therefore', '∴'],
]

const TRIG_COMMANDS = [
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'cosec',
  'csc',
  'log',
  'ln',
  'lim',
]

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
  x: 'ˣ',
}

function toSuperscript(value: string): string {
  return [...value].map((char) => SUPERSCRIPT_DIGITS[char] ?? char).join('')
}

function replaceTrigCommands(text: string): string {
  let result = text
  for (const fn of TRIG_COMMANDS) {
    result = result.replace(new RegExp(`\\\\${fn}(?![a-zA-Z])`, 'g'), fn)
  }
  return result
}

function replaceGreekAndSymbols(text: string): string {
  let result = text
  for (const [command, symbol] of GREEK_REPLACEMENTS) {
    result = result.replace(
      new RegExp(`\\${command}(?![a-zA-Z])`, 'g'),
      symbol,
    )
  }
  return result
}

/** Repeatedly convert \\frac and \\sqrt until stable (handles shallow nesting). */
function replaceFractionsAndRoots(text: string): string {
  let previous = ''
  let current = text
  while (previous !== current) {
    previous = current
    current = current.replace(
      /\\frac\{([^{}]*)\}\{([^{}]*)\}/g,
      (_, numerator: string, denominator: string) =>
        `(${numerator.trim()})/(${denominator.trim()})`,
    )
    current = current.replace(
      /\\sqrt\{([^{}]*)\}/g,
      (_, inner: string) => `√(${inner.trim()})`,
    )
  }
  return current
}

function replaceSuperscriptsAndSubscripts(text: string): string {
  return text
    .replace(/\^\{([^{}]+)\}/g, (_, exp: string) => toSuperscript(exp))
    .replace(/\^([0-9a-zA-Z+\-()]+)/g, (_, exp: string) => toSuperscript(exp))
    .replace(/_\{([^{}]+)\}/g, (_, sub: string) => `₍${sub}₎`)
    .replace(/_([0-9a-zA-Z]+)/g, (_, sub: string) => `₍${sub}₎`)
}

function stripRemainingLatex(text: string): string {
  return text
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/\\left|\\right/g, '')
    .replace(/\\qquad/g, '    ')
    .replace(/\\quad/g, '  ')
    .replace(/\\[,;!]/g, ' ')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/[{}]/g, '')
}

/** Strip LaTeX delimiters and convert math to readable plain text for PDF. */
export function plainReportText(text: string | null | undefined): string {
  if (!text?.trim()) return ''

  let result = text
    .replace(/\\\\\(/g, '\\(')
    .replace(/\\\\\)/g, '\\)')
    .replace(/\\text\{([^{}]*)\}\s*\}/g, '\\text{$1}')
    .replace(/\\\(|\\\)|\\\[|\\\]/g, '')
    .replace(/\$\$/g, '')
    .replace(/(?<!\$)\$([^$\n]+)\$(?!\$)/g, '$1')

  result = replaceFractionsAndRoots(result)
  result = replaceTrigCommands(result)
  result = replaceGreekAndSymbols(result)
  result = replaceSuperscriptsAndSubscripts(result)
  result = stripRemainingLatex(result)
  result = result.replace(/π/g, 'π').replace(/√/g, '√')
  result = result.replace(/\s+/g, ' ').trim()

  return result
}

export function sanitizeFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[/\\?%*:|"<>]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned || 'student'
}

export function formatReportDate(): string {
  return new Date().toISOString().slice(0, 10)
}

export function formatReportTimestamp(): string {
  return new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}
