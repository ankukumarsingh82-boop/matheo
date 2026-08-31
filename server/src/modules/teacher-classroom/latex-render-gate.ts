import katex from 'katex';
import {
  latexFragmentLooksDamaged,
  sanitizeMcqFragment,
  stripLatexDebris,
} from './mcq-body-parser';

/**
 * Storage-time "will this actually render" gate.
 *
 * The teacher UI renders with KaTeX and `throwOnError: true`, so a single stray
 * brace makes an entire option fall back to raw TeX (`\le` shown literally).
 * Validating with the same engine before persisting keeps unrenderable
 * fragments out of the database; anything that survives repair is flagged for
 * teacher review instead of silently shipping broken math.
 */

export type LatexGateStatus = 'ok' | 'repaired' | 'failed';

export type LatexGateResult = {
  status: LatexGateStatus;
  /** Best available text: the original when ok, the repaired text otherwise. */
  text: string;
  /** Human-readable reason, present when status is not 'ok'. */
  reason?: string;
};

/**
 * Depth-aware split into math / prose tokens. Mirrors the app's
 * `tokenizeMathSegments` so the gate sees exactly what the renderer will.
 */
function tokenizeMathSegments(src: string): string[] {
  const tokens: string[] = [];
  let buffer = '';
  let i = 0;

  const flush = () => {
    if (buffer) {
      tokens.push(buffer);
      buffer = '';
    }
  };

  const takeDelimited = (start: number, open: string, close: string) => {
    let depth = 0;
    let cursor = start;
    while (cursor < src.length) {
      if (src.startsWith(open, cursor)) {
        depth += 1;
        cursor += open.length;
        continue;
      }
      if (src.startsWith(close, cursor)) {
        depth -= 1;
        cursor += close.length;
        if (depth === 0) return { text: src.slice(start, cursor), end: cursor };
        continue;
      }
      cursor += 1;
    }
    return null;
  };

  while (i < src.length) {
    if (src.startsWith('$$', i)) {
      const end = src.indexOf('$$', i + 2);
      if (end >= 0) {
        flush();
        tokens.push(src.slice(i, end + 2));
        i = end + 2;
        continue;
      }
    }
    if (src[i] === '$' && src[i + 1] !== '$') {
      const end = src.indexOf('$', i + 1);
      if (end > i) {
        flush();
        tokens.push(src.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }
    if (src.startsWith('\\[', i)) {
      const span = takeDelimited(i, '\\[', '\\]');
      if (span) {
        flush();
        tokens.push(span.text);
        i = span.end;
        continue;
      }
    }
    if (src.startsWith('\\(', i)) {
      const span = takeDelimited(i, '\\(', '\\)');
      if (span) {
        flush();
        tokens.push(span.text);
        i = span.end;
        continue;
      }
    }
    buffer += src[i];
    i += 1;
  }

  flush();
  return tokens;
}

function katexRejects(tex: string, displayMode: boolean): string | null {
  try {
    katex.renderToString(tex, { displayMode, throwOnError: true, strict: 'ignore' });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'KaTeX parse error';
  }
}

function katexRejectsCommandFragments(probe: string): string | null {
  const fragments = probe.match(/\\[A-Za-z]+(?:\s*\{[^{}]*\})*/g) ?? [];
  for (const fragment of fragments) {
    const failure = katexRejects(fragment, false);
    if (failure) return failure;
  }
  return null;
}

/** Any TeX command means the app will wrap a bare fragment in math mode. */
const HAS_TEX_COMMAND_RE = /\\[A-Za-z]+/;
const HAS_MATH_DELIMITER_RE = /\$\$|\$|\\\[|\\\(/;
const DISPLAY_ENV_NAMES = 'aligned|align\\*|align|gather\\*|gather|cases|matrix|pmatrix|bmatrix|vmatrix|Vmatrix';
const DISPLAY_ENV_RE = new RegExp(`\\\\begin\\{(?:${DISPLAY_ENV_NAMES})\\}`);
const DISPLAY_ENV_BEGIN_RE = new RegExp(`\\\\begin\\{(${DISPLAY_ENV_NAMES})\\}`, 'g');
const LEFTOVER_DISPLAY_ENV_RE = new RegExp(`\\\\begin\\{(?:${DISPLAY_ENV_NAMES})\\}`);
const BARE_MATH_COMMAND_RE = /\\(?:dfrac|tfrac|frac|binom|sqrt|sum|int|lim|sin|cos|tan)\b/g;

function isDelimitedMathToken(token: string): boolean {
  return (
    (token.startsWith('$$') && token.endsWith('$$') && token.length >= 4) ||
    (token.startsWith('$') && token.endsWith('$') && token.length >= 2 && !token.startsWith('$$')) ||
    (token.startsWith('\\[') && token.endsWith('\\]') && token.length >= 4) ||
    (token.startsWith('\\(') && token.endsWith('\\)') && token.length >= 4)
  );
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

/** Same wrap MathText uses so mixed `$...$` + `\begin{cases}` becomes KaTeX display math. */
export function wrapBareDisplayEnvironments(text: string): string {
  if (!text || !DISPLAY_ENV_RE.test(text)) return text;
  return tokenizeMathSegments(text)
    .map((token) => (isDelimitedMathToken(token) ? token : wrapBareDisplayEnvironmentsInProse(token)))
    .join('');
}

function leftoverMathInProse(token: string, mixedDelimiters = false): string | null {
  if (!token.trim()) return null;
  if (LEFTOVER_DISPLAY_ENV_RE.test(token)) return 'leftover display environment in prose';
  if (!mixedDelimiters) return null;
  if (/\\dfrac\b/.test(token) || /\\frac\s*\{/.test(token)) return 'leftover LaTeX commands in prose';
  const hits = token.match(BARE_MATH_COMMAND_RE) ?? [];
  if (hits.length >= 2) return 'leftover LaTeX commands in prose';
  return null;
}

function hasTableMarkup(fragment: string): boolean {
  return (
    /\[TABLE\]/i.test(fragment) ||
    /\\begin\{tabular/.test(fragment) ||
    /^\s*\|.+\|\s*$/m.test(fragment)
  );
}

function stripTableMarkupForLatexGate(fragment: string): string {
  return fragment
    .replace(/\[TABLE\][\s\S]*?\[\/TABLE\]/gi, ' ')
    .split('\n')
    .filter((line) => {
      const t = line.trim();
      if (/^\[TABLE\]/i.test(t) || /^\[\/TABLE\]/i.test(t)) return false;
      if (/^\|.*\|$/.test(t)) return false;
      if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(t)) return false;
      if (/\\begin\{tabular|\\end\{tabular|\\hline\b/.test(t)) return false;
      return true;
    })
    .join('\n');
}

/** First reason this fragment would not render, or null when it is fine. */
function findRenderProblem(fragment: string): string | null {
  const trimmed = fragment.trim();
  if (!trimmed) return null;
  const probe = hasTableMarkup(trimmed) ? stripTableMarkupForLatexGate(trimmed).trim() : trimmed;
  if (!probe) return null;

  if (latexFragmentLooksDamaged(probe)) {
    return 'unbalanced or stray LaTeX delimiters';
  }

  const mixedDelimiters = HAS_MATH_DELIMITER_RE.test(probe);
  for (const token of tokenizeMathSegments(probe)) {
    const isInline = token.startsWith('\\(') && token.endsWith('\\)');
    const isDisplay = token.startsWith('\\[') && token.endsWith('\\]');
    const isDollarBlock = token.startsWith('$$') && token.endsWith('$$') && token.length >= 4;
    const isDollar =
      !isDollarBlock && token.startsWith('$') && token.endsWith('$') && token.length >= 2;

    if (isInline || isDisplay || isDollarBlock || isDollar) {
      const tex = isDollar ? token.slice(1, -1) : token.slice(2, -2);
      const failure = katexRejects(tex, isDisplay || isDollarBlock);
      if (failure) return failure;
      continue;
    }

    if (/\\\(|\\\)|\\\[|\\\]/.test(token)) {
      return 'leftover math delimiter in prose';
    }
    if (/\\text\{/.test(token)) {
      return 'unclosed \\text{ in prose';
    }
    const leftover = leftoverMathInProse(token, mixedDelimiters);
    if (leftover) return leftover;
  }

  // Bare math (`-x \le -7`) gets wrapped by the renderer, so validate it wrapped.
  // After unwrapping a prose sentence, leftover `\mathrm{m/s}` must not send the
  // whole English sentence through KaTeX.
  if (!HAS_MATH_DELIMITER_RE.test(probe) && HAS_TEX_COMMAND_RE.test(probe)) {
    if (isProseMathSpan(probe)) {
      return katexRejectsCommandFragments(probe);
    }
    const failure = katexRejects(probe, false);
    if (failure) return failure;
  }

  return null;
}

/**
 * Validate a stem/option, attempting one cleanup pass before giving up.
 */
export function validateWorksheetLatex(fragment: string | null | undefined): LatexGateResult {
  const original = (fragment ?? '').trim();
  if (!original) return { status: 'ok', text: original };

  const wrapped = wrapBareDisplayEnvironments(original);
  if (!findRenderProblem(wrapped)) {
    return wrapped === original
      ? { status: 'ok', text: original }
      : { status: 'repaired', text: wrapped };
  }

  if (hasTableMarkup(original)) {
    const remaining = findRenderProblem(original);
    return remaining
      ? { status: 'failed', text: original, reason: remaining }
      : { status: 'ok', text: original };
  }

  const repaired = wrapBareDisplayEnvironments(stripLatexDebris(sanitizeMcqFragment(original)));
  const remaining = findRenderProblem(repaired);
  if (!remaining) {
    return { status: 'repaired', text: repaired };
  }

  // Keep the repaired text even when it still fails: it is never worse.
  return { status: 'failed', text: repaired || original, reason: remaining };
}

export type GatedQuestionLatex = {
  body: string;
  options?: Array<{ key: string; text: string }>;
  issues: string[];
  /** True only when KaTeX still cannot render the stem or an option after wrap/repair. */
  failed: boolean;
};

/**
 * Run the gate over a question's stem and options, returning repaired text plus
 * validation issues for anything still unrenderable.
 */
const MATH_WORD_RE = /\\?[A-Za-z]+/g;
const MATH_IDENTIFIERS = new Set([
  'sin',
  'cos',
  'tan',
  'sec',
  'cot',
  'csc',
  'log',
  'ln',
  'hcf',
  'lcm',
  'gcd',
  'frac',
  'sqrt',
  'text',
  'left',
  'right',
  'theta',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'pi',
  'infty',
  'inf',
  'cdot',
  'times',
  'div',
  'leq',
  'geq',
  'neq',
  'quad',
  'qquad',
  'overline',
  'underline',
  'mathrm',
  'mathbf',
  'mathit',
]);

function isProseMathSpan(inner: string): boolean {
  const tokens = inner.match(MATH_WORD_RE) ?? [];
  const longWords: string[] = [];
  for (const raw of tokens) {
    const word = raw.replace(/^\\+/, '').toLowerCase();
    if (word.length < 3) continue;
    longWords.push(word);
  }
  if (longWords.length === 0) return false;
  const proseCount = longWords.filter((word) => !MATH_IDENTIFIERS.has(word)).length;
  return proseCount / longWords.length >= 0.6;
}

function mathSpanInner(token: string): string | null {
  if (token.startsWith('$$') && token.endsWith('$$') && token.length >= 4) return token.slice(2, -2);
  if (token.startsWith('\\[') && token.endsWith('\\]') && token.length >= 4) return token.slice(2, -2);
  if (token.startsWith('\\(') && token.endsWith('\\)') && token.length >= 4) return token.slice(2, -2);
  if (token.startsWith('$') && token.endsWith('$') && token.length >= 2 && !token.startsWith('$$')) {
    return token.slice(1, -1);
  }
  return null;
}

function unwrapProseMathSpans(text: string): { text: string; unwrapped: boolean } {
  const tokens = tokenizeMathSegments(text);
  let unwrapped = false;
  const next = tokens.map((token) => {
    const inner = mathSpanInner(token);
    if (inner != null && isProseMathSpan(inner)) {
      unwrapped = true;
      return inner;
    }
    return token;
  });
  return { text: next.join(''), unwrapped };
}

export function gateQuestionLatex(
  body: string,
  options?: Array<{ key: string; text: string }>,
): GatedQuestionLatex {
  const issues: string[] = [];
  const prose = unwrapProseMathSpans(body);
  if (prose.unwrapped) {
    issues.push('Unwrapped prose from math mode');
  }

  const bodyResult = validateWorksheetLatex(prose.text);
  let failed = bodyResult.status === 'failed';
  if (bodyResult.status === 'failed') {
    issues.push(`LaTeX may not render in the question text: ${bodyResult.reason}`);
  }

  const gatedOptions = options?.map((option) => {
    const result = validateWorksheetLatex(option.text);
    if (result.status === 'failed') {
      failed = true;
      issues.push(`LaTeX may not render in option ${option.key}: ${result.reason}`);
    }
    return { ...option, text: result.text };
  });

  return {
    body: bodyResult.text || prose.text || body,
    options: gatedOptions,
    issues,
    failed,
  };
}

function optionsForLatexGate(options: unknown): Array<{ key: string; text: string }> | undefined {
  if (options == null) return undefined;
  if (Array.isArray(options)) {
    const mapped = options.flatMap((item, index) => {
      if (typeof item === 'string') {
        const text = item.trim();
        return text ? [{ key: String.fromCharCode(65 + index), text }] : [];
      }
      if (item && typeof item !== 'object') return [];
      if (item && typeof item === 'object') {
        const record = item as { key?: unknown; text?: unknown };
        const text = typeof record.text === 'string' ? record.text.trim() : '';
        if (!text) return [];
        const key = typeof record.key === 'string' && record.key.trim()
          ? record.key.trim()
          : String.fromCharCode(65 + index);
        return [{ key, text }];
      }
      return [];
    });
    return mapped.length ? mapped : undefined;
  }
  if (typeof options === 'object') {
    const choices = (options as { choices?: unknown }).choices;
    if (Array.isArray(choices)) return optionsForLatexGate(choices);
  }
  return undefined;
}

function repairSubQuestions(value: unknown): { value: unknown; failed: boolean } {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const nestedKey = Array.isArray(record.subParts)
      ? 'subParts'
      : Array.isArray(record.sub_questions)
        ? 'sub_questions'
        : null;
    if (nestedKey) {
      const nested = repairSubQuestions(record[nestedKey]);
      return { value: { ...record, [nestedKey]: nested.value }, failed: nested.failed };
    }
  }
  if (!Array.isArray(value)) return { value, failed: false };
  let failed = false;
  const next = value.map((item) => {
    if (typeof item === 'string') {
      const gated = gateQuestionLatex(item);
      if (gated.failed) failed = true;
      return gated.body;
    }
    if (!item || typeof item !== 'object') return item;
    const record = item as Record<string, unknown>;
    const repaired = { ...record };
    for (const key of ['body', 'latexBody', 'prompt', 'text'] as const) {
      const text = record[key];
      if (typeof text !== 'string' || !text.trim()) continue;
      const gated = gateQuestionLatex(text);
      if (gated.failed) failed = true;
      repaired[key] = gated.body;
    }
    return repaired;
  });
  return { value: next, failed };
}

export type GatedKbQuestion = {
  failed: boolean;
  body: string;
  options?: Array<{ key: string; text: string }>;
  casePassage: string | null;
  subQuestions: unknown;
};

export function gateKbQuestionRow(row: {
  body?: string | null;
  options?: unknown;
  casePassage?: string | null;
  subQuestions?: unknown;
}): GatedKbQuestion {
  const bodyGate = gateQuestionLatex(row.body ?? '', optionsForLatexGate(row.options));
  let failed = bodyGate.failed;
  let casePassage = row.casePassage ?? null;
  const passage = row.casePassage?.trim();
  if (passage) {
    const passageGate = gateQuestionLatex(passage);
    failed = failed || passageGate.failed;
    casePassage = passageGate.body;
  }
  const subQuestions = repairSubQuestions(row.subQuestions);
  failed = failed || subQuestions.failed;
  return {
    failed,
    body: bodyGate.body,
    options: bodyGate.options,
    casePassage,
    subQuestions: subQuestions.value,
  };
}

/** True when a KB row would still show raw/broken TeX after wrap + repair. */
export function kbQuestionLatexFailed(row: {
  body?: string | null;
  options?: unknown;
  casePassage?: string | null;
  subQuestions?: unknown;
}): boolean {
  return gateKbQuestionRow(row).failed;
}
