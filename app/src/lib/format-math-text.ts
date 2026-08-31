import { isTableMarkupLine } from './display-tables.ts';
import { tokenizeMathSegments } from './tokenize-math-segments.ts';

const FENCED_MATH_BLOCK_RE = /```(?:latex|tex|math)?\s*([\s\S]*?)```/gi;
const HAS_MATH_DELIMITER_RE = /\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)/;
const LEADING_MARKER_RE = /^(\s*(?:[-*•]|\d+[.)])\s+)(.*)$/;
const COLON_LEAD_RE = /^([^:]{1,48}:)\s+(.+)$/;
const DISPLAY_ENV_NAMES = 'aligned|align\\*|align|gather\\*|gather|cases|matrix|pmatrix|bmatrix|vmatrix|Vmatrix';
const DISPLAY_ENV_RE = new RegExp(`\\\\begin\\{(?:${DISPLAY_ENV_NAMES})\\}`);
const DISPLAY_ENV_BEGIN_RE = new RegExp(`\\\\begin\\{(${DISPLAY_ENV_NAMES})\\}`, 'g');
const LEFTOVER_DISPLAY_ENV_RE = new RegExp(`\\\\begin\\{(?:${DISPLAY_ENV_NAMES})\\}`);
const BARE_MATH_COMMAND_RE = /\\(?:dfrac|tfrac|frac|binom|sqrt|sum|int|lim|sin|cos|tan)\b/g;
/** Any LaTeX command counts — `\in` / `\infty` must not fall through to token-splitting. */
const MATH_SIGNAL_RE =
  /(?:\\[A-Za-z]+|[=+\-*/^_<>]|[×÷√∑∫≈≤≥∈∉∪∩⊂⊆]|[≤≥]|(?:\d+[a-zA-Z])|(?:[A-Za-z]\s*=\s*))/;

const KNOWN_MATH_WORDS = new Set([
  'add',
  'answer',
  'area',
  'base',
  'divide',
  'equation',
  'factor',
  'find',
  'height',
  'minus',
  'multiply',
  'perimeter',
  'plus',
  'product',
  'radius',
  'ratio',
  'result',
  'root',
  'simplify',
  'solve',
  'sum',
  'therefore',
  'value',
]);

export type MathTextMode = 'default' | 'llm-math';

export function formatMathText(text: string, mode: MathTextMode = 'default') {
  if (mode !== 'llm-math') return text;

  const normalized = wrapBareDisplayEnvironments(
    text
      .replace(/\r\n?/g, '\n')
      .replace(/\u0008/g, '\\b')
      .replace(/\u000c/g, '\\f')
      .replace(/\u000b/g, '\\v')
      .replace(/\t/g, '\\t')
      .replace(FENCED_MATH_BLOCK_RE, (_match, block: string) => {
        const body = block.trim();
        return body ? `\n\\[\n${body}\n\\]\n` : '';
      }),
  );

  return normalized
    .split('\n')
    .map((line) => formatMathLine(line))
    .join('\n');
}

/** Wrap leftover `\begin{cases}` / matrix / aligned so KaTeX sees them even on mixed `$...$` lines. */
export function wrapBareDisplayEnvironments(text: string): string {
  if (!text || !DISPLAY_ENV_RE.test(text)) return text;
  return tokenizeMathSegments(text)
    .map((token) => (isDelimitedMathToken(token) ? token : wrapBareDisplayEnvironmentsInProse(token)))
    .join('');
}

export function leftoverMathInProse(
  token: string,
  options: { mixedDelimiters?: boolean } = {},
): string | null {
  if (!token.trim()) return null;
  if (LEFTOVER_DISPLAY_ENV_RE.test(token)) return 'leftover display environment in prose';
  // Bare `\frac` options are wrapped as a whole fragment. Only flag command soup
  // when this token sits next to already-delimited math (the mixed-line bug).
  if (!options.mixedDelimiters) return null;
  if (/\\dfrac\b/.test(token) || /\\frac\s*\{/.test(token)) return 'leftover LaTeX commands in prose';
  const hits = token.match(BARE_MATH_COMMAND_RE) ?? [];
  if (hits.length >= 2) return 'leftover LaTeX commands in prose';
  return null;
}

function isDelimitedMathToken(token: string): boolean {
  return (
    (token.startsWith('$$') && token.endsWith('$$') && token.length >= 4) ||
    (token.startsWith('$') && token.endsWith('$') && token.length >= 2 && !token.startsWith('$$')) ||
    (token.startsWith('\\[') && token.endsWith('\\]') && token.length >= 4) ||
    (token.startsWith('\\(') && token.endsWith('\\)') && token.length >= 4)
  );
}

function wrapBareDisplayEnvironmentsInProse(prose: string): string {
  let out = '';
  let i = 0;
  DISPLAY_ENV_BEGIN_RE.lastIndex = 0;
  while (i < prose.length) {
    DISPLAY_ENV_BEGIN_RE.lastIndex = i;
    const match = DISPLAY_ENV_BEGIN_RE.exec(prose);
    if (!match || match.index == null) {
      out += prose.slice(i);
      break;
    }
    out += prose.slice(i, match.index);
    const span = takeDisplayEnvSpan(prose, match.index, match[1]);
    if (!span) {
      out += prose.slice(match.index);
      break;
    }
    out += `\\[${prose.slice(match.index, span.end)}\\]`;
    i = span.end;
  }
  return out;
}

function takeDisplayEnvSpan(src: string, start: number, env: string): { end: number } | null {
  const open = `\\begin{${env}}`;
  const close = `\\end{${env}}`;
  let depth = 0;
  let i = start;
  while (i < src.length) {
    if (src.startsWith(open, i)) {
      depth += 1;
      i += open.length;
      continue;
    }
    if (src.startsWith(close, i)) {
      depth -= 1;
      i += close.length;
      if (depth === 0) return { end: i };
      continue;
    }
    i += 1;
  }
  return null;
}

function formatMathLine(line: string) {
  const trimmed = line.trim();
  if (!trimmed) return line;
  if (HAS_MATH_DELIMITER_RE.test(trimmed)) return line;
  if (isTableMarkupLine(line)) return line;
  if (/\|{3,}\/?/.test(trimmed) && !/\\[A-Za-z]+/.test(trimmed)) return line;

  const markerMatch = line.match(LEADING_MARKER_RE);
  if (markerMatch) {
    const [, prefix, rest] = markerMatch;
    return `${prefix}${formatMathSegment(rest)}`;
  }

  return formatMathSegment(line);
}

function formatMathSegment(segment: string) {
  const trimmed = segment.trim();
  if (!trimmed || HAS_MATH_DELIMITER_RE.test(trimmed)) return segment;

  const colonMatch = trimmed.match(COLON_LEAD_RE);
  if (colonMatch && isLikelyMathExpression(colonMatch[2])) {
    return `${colonMatch[1]} \\(${colonMatch[2].trim()}\\)`;
  }

  if (isLikelyMathExpression(trimmed)) {
    // Short single-line expressions (MCQ options) stay inline; display envs stay block.
    if (DISPLAY_ENV_RE.test(trimmed) || trimmed.includes('\n') || trimmed.length > 96) {
      return `\\[${trimmed}\\]`;
    }
    return `\\(${trimmed}\\)`;
  }

  return wrapInlineMathTokens(segment);
}

function isLikelyMathExpression(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (isTableMarkupLine(trimmed)) return false;
  if (/\|{3,}\/?/.test(trimmed) && !/\\[A-Za-z]+/.test(trimmed)) return false;
  if (DISPLAY_ENV_RE.test(trimmed)) return true;
  if (trimmed.length > 160) return false;
  if (!MATH_SIGNAL_RE.test(trimmed)) return false;

  // Do not count LaTeX command names (left, frac, infty, …) as English prose.
  const withoutCommands = trimmed.replace(/\\[A-Za-z]+/g, ' ');
  const proseWords = (withoutCommands.match(/[A-Za-z]{4,}/g) ?? []).filter(
    (word) => !KNOWN_MATH_WORDS.has(word.toLowerCase()),
  );
  if (proseWords.length > 2) return false;

  const visible = trimmed.replace(/\s+/g, '');
  const mathishChars = (visible.match(/[0-9A-Za-z=+\-*/^_<>()[\]{}\\.,:%|×÷√∑∫≈≤≥∈∉∪∩⊂⊆]/g) ?? []).length;

  return visible.length > 0 && mathishChars / visible.length >= 0.72;
}

function wrapInlineMathTokens(segment: string) {
  const parts = segment.split(/(\s+)/);
  const out: string[] = [];
  let mathRun: { lead: string; body: string; trail: string } | null = null;
  let pendingWs = '';

  const flush = () => {
    if (mathRun) {
      out.push(`${mathRun.lead}\\(${mathRun.body}\\)${mathRun.trail}`);
      mathRun = null;
    }
    if (pendingWs) {
      out.push(pendingWs);
      pendingWs = '';
    }
  };

  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      if (mathRun) pendingWs += part;
      else out.push(part);
      continue;
    }
    if (HAS_MATH_DELIMITER_RE.test(part)) {
      flush();
      out.push(part);
      continue;
    }
    const m = part.match(/^([^A-Za-z0-9\\{[(<|]*)(.*?)([.,;:!?]*)$/);
    if (!m) {
      flush();
      out.push(part);
      continue;
    }
    const [, lead, core, trail] = m;
    const isMath = isInlineMathToken(core);
    const isOperand = isMathOperandToken(core);

    if (mathRun) {
      if (isMath || isOperand) {
        mathRun.body += pendingWs + lead + core;
        mathRun.trail = trail;
        pendingWs = '';
        if (trail) flush();
      } else {
        flush();
        out.push(part);
      }
    } else if (isMath) {
      mathRun = { lead, body: core, trail };
      if (trail) flush();
    } else {
      out.push(part);
    }
  }
  flush();
  return out.join('');
}

function isInlineMathToken(token: string) {
  if (!token) return false;
  if (token.length > 120) return false;
  if (/^[\d.,+-]+$/.test(token)) return false;
  if (/^[A-Za-z]{3,}$/.test(token)) return false;

  return (
    token.includes('\\') ||
    (/[{}_^]/.test(token) && /[A-Za-z0-9]/.test(token)) ||
    (/[=<>|]/.test(token) && /[A-Za-z0-9]/.test(token))
  );
}

// Looser predicate used only to extend an already-open math run across
// short operand-like tokens (single letters, digits, brackets, short
// expressions with math characters). Multi-letter words (prose) close the run.
function isMathOperandToken(token: string): boolean {
  if (!token) return false;
  if (/^[A-Za-z]{2,}$/.test(token)) return false;
  return token.length === 1 || /[\d{}_^=<>|+\-*/.]/.test(token);
}
