export type McqOption = { key: string; text: string };

export type McqParseResult = {
  stem: string;
  options: McqOption[];
};

const STRAY_TEXT_BRACE_RE = /\\text\{([a-dA-D])\}\s*\}/g;

/**
 * LaTeX fragment hygiene.
 *
 * Corrector/OCR output routinely carries debris that KaTeX refuses to parse: a
 * stray closing brace left behind by `\text{a} }`, or a half-peeled `\(` /
 * `\text{` tail produced by nested-wrapper surgery. KaTeX fails the whole
 * expression on any of these, so raw TeX ends up visible in the UI.
 *
 * These primitives live here (rather than a shared import) so the app and
 * server copies of this file stay byte-identical — see mcq-body-parser.sync.spec.
 */

/** Leading `}` or `\}` — never valid at the start of an option or stem. */
const LEADING_STRAY_BRACE_RE = /^\s*\\?\}\s*/;
/** `\text{` with no closing brace before the end of the fragment. */
const TRAILING_OPEN_TEXT_RE = /\s*\\text\{[^{}]*$/;
/** A dangling inline-math opener at the very end. */
const TRAILING_OPEN_MATH_RE = /\s*\\\($/;

/**
 * Delete only those `\(` / `\)` that have no partner, wherever they sit.
 *
 * Blindly stripping edge delimiters was the original sin: on a balanced
 * fragment like `If \(x < 7\), then \(\text{a}\)` it removed the real closer
 * and produced an unrenderable `… \(\text{a`. Mid-string orphans are just as
 * common (`\frac{q}{r}\)    [CBSE 2024]`), so match openers to closers and
 * drop the unpaired ones.
 */
function dropUnmatchedInlineMathDelimiters(text: string): string {
  const openStack: number[] = [];
  const drop = new Set<number>();
  let i = 0;

  while (i < text.length) {
    if (text.startsWith('\\(', i)) {
      openStack.push(i);
      i += 2;
      continue;
    }
    if (text.startsWith('\\)', i)) {
      if (openStack.length) openStack.pop();
      else drop.add(i);
      i += 2;
      continue;
    }
    i += 1;
  }
  for (const unclosed of openStack) drop.add(unclosed);
  if (!drop.size) return text;

  let result = '';
  let cursor = 0;
  while (cursor < text.length) {
    if (drop.has(cursor)) {
      cursor += 2;
      continue;
    }
    result += text[cursor];
    cursor += 1;
  }
  return result;
}

/**
 * Remove render-breaking debris: unpaired inline-math delimiters, leading
 * stray braces, and dangling `\(` / `\text{` tails. Applied repeatedly because
 * one strip can expose another (`… then \(\text{` needs two passes).
 */
export function stripLatexDebris(text: string): string {
  let result = text.trim();
  for (let i = 0; i < 6; i += 1) {
    const next = dropUnmatchedInlineMathDelimiters(
      result
        .replace(LEADING_STRAY_BRACE_RE, '')
        .replace(TRAILING_OPEN_TEXT_RE, '')
        .replace(TRAILING_OPEN_MATH_RE, ''),
    )
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
    if (next === result) break;
    result = next;
  }
  return result;
}

/**
 * A question stem never legitimately ends with a bare choice label; when it
 * does, the label leaked out of the options during splitting.
 */
export function stripTrailingChoiceLabel(text: string): string {
  const trimmed = text.trim();
  const stripped = trimmed
    .replace(/\s*\\\(\s*\\text\{[a-d]\}\s*\\\)\s*$/i, '')
    .replace(/\s*\\text\{[a-d]\}\s*$/i, '')
    .replace(/\s*\([a-d]\)\s*$/, '')
    // Extract leak: `A.\ 4` / `A.\\ 4` after options were already split out.
    .replace(/\s*\n?[A-D]\.\s*\\?\s*\S+\s*$/i, '')
    .trim();
  // Only accept the strip when a usable stem remains.
  return stripped.length >= 10 ? stripped : trimmed;
}

/** Inline-math delimiters must pair up and never close below zero. */
function inlineMathDelimitersUnbalanced(text: string): boolean {
  let depth = 0;
  let i = 0;
  while (i < text.length) {
    if (text.startsWith('\\(', i)) {
      depth += 1;
      i += 2;
      continue;
    }
    if (text.startsWith('\\)', i)) {
      depth -= 1;
      if (depth < 0) return true;
      i += 2;
      continue;
    }
    i += 1;
  }
  return depth !== 0;
}

/** Group braces must pair up once escaped literals (`\{`, `\}`) are removed. */
function bracesUnbalanced(text: string): boolean {
  const withoutEscapes = text.replace(/\\\\/g, '').replace(/\\[{}]/g, '');
  let depth = 0;
  for (const char of withoutEscapes) {
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth < 0) return true;
    }
  }
  return depth !== 0;
}

/**
 * Parentheses / brackets must balance, allowing half-open interval notation
 * such as `(-7, 11]` and `[5, \infty)` which is valid set notation.
 */
export function bracketsLookUnbalanced(text: string): boolean {
  const forBalance = text
    .replace(/\([^()[\]]*\]/g, 'OK')
    .replace(/\[[^()[\]]*\)/g, 'OK');

  let paren = 0;
  let bracket = 0;
  for (const char of forBalance) {
    if (char === '(') paren += 1;
    else if (char === ')') paren -= 1;
    else if (char === '[') bracket += 1;
    else if (char === ']') bracket -= 1;
    if (paren < 0 || bracket < 0) return true;
  }
  return paren !== 0 || bracket !== 0;
}

/**
 * True when a stored stem/option carries debris that would break rendering.
 * Used to decide whether to distrust persisted values and re-derive from the
 * raw body, and to flag questions for teacher review.
 */
export function latexFragmentLooksDamaged(text: string | null | undefined): boolean {
  const trimmed = text?.trim();
  if (!trimmed) return false;

  if (LEADING_STRAY_BRACE_RE.test(trimmed)) return true;
  if (TRAILING_OPEN_TEXT_RE.test(trimmed)) return true;
  if (TRAILING_OPEN_MATH_RE.test(trimmed)) return true;
  if (inlineMathDelimitersUnbalanced(trimmed)) return true;
  if (bracesUnbalanced(trimmed)) return true;
  if (bracketsLookUnbalanced(trimmed)) return true;

  return false;
}

export type AnchoredMcqLabel = {
  key: string;
  labelStart: number;
  textStart: number;
};

/**
 * True when `index` starts a real choice label, not algebra/interval debris
 * like `(x-a)` or `(−∞, a)`.
 */
export function isAnchoredMcqLabelIndex(body: string, index: number): boolean {
  if (index <= 0) return true;
  const beforeWindow = body.slice(Math.max(0, index - 10), index);
  // Corrector often wraps choices as \(A) … \) or \((B) … \).
  if (/\\qquad\s*$/i.test(beforeWindow) || /\\\(\s*$/.test(beforeWindow)) return true;
  const prev = body[index - 1];
  if (!/\s/.test(prev)) return false;
  // Reject interval tails: ", a)" / ", (a)"
  let i = index - 1;
  while (i >= 0 && /\s/.test(body[i]!)) i -= 1;
  if (i >= 0 && body[i] === ',') return false;
  return true;
}

/** Collect A–D choice labels that are whitespace / qqquad / start anchored. */
export function findAnchoredMcqLabels(body: string): AnchoredMcqLabel[] {
  if (!body) return [];
  const found: AnchoredMcqLabel[] = [];
  const seenStarts = new Set<number>();

  const push = (keyRaw: string, labelStart: number, textStart: number) => {
    const key = keyRaw.toUpperCase();
    if (!/^[A-D]$/.test(key)) return;
    if (!isAnchoredMcqLabelIndex(body, labelStart)) return;
    if (seenStarts.has(labelStart)) return;
    seenStarts.add(labelStart);
    found.push({ key, labelStart, textStart });
  };

  let match: RegExpExecArray | null;
  const parenRe = /\(([A-Da-d])\)\s*/g;
  while ((match = parenRe.exec(body)) !== null) {
    push(match[1], match.index, match.index + match[0].length);
  }

  const textRe = /\\text\{([A-Da-d])\}\s*/g;
  while ((match = textRe.exec(body)) !== null) {
    push(match[1], match.index, match.index + match[0].length);
  }

  const bareRe = /([A-Da-d])[.)]\s*/g;
  while ((match = bareRe.exec(body)) !== null) {
    // Skip the letter inside a real `(a)` form (already counted).
    // Keep `\(A)` where '(' is an inline-math delimiter.
    if (match.index > 0 && body[match.index - 1] === '(') {
      const isMathOpen = match.index >= 2 && body[match.index - 2] === '\\';
      if (!isMathOpen) continue;
    }
    push(match[1], match.index, match.index + match[0].length);
  }

  found.sort((a, b) => a.labelStart - b.labelStart);
  return found;
}

export function bodyHasAnchoredMcqLabels(body: string, min = 2): boolean {
  return findAnchoredMcqLabels(body).length >= min;
}

/** Prove/show/verify stems without real MCQ structure should never promote to MCQ. */
export function bodyLooksLikeNonMcqProveStem(body: string): boolean {
  if (!/\b(?:prove|show|verify)\s+that\b/i.test(body)) return false;
  if (/\\qquad/i.test(body)) return false;
  if (bodyHasAnchoredMcqLabels(body, 2)) return false;
  return true;
}

/**
 * Internal-choice "(A) … OR (B)" questions must not be parsed as MCQs.
 * Shape: exactly anchored paren labels (A) and (B) (no C/D), with a standalone
 * `OR` line between them. Uses paren labels only so algebra like `A.P.` is ignored.
 */
export function isInternalChoiceBody(body: string): boolean {
  if (!body?.trim()) return false;
  const parenLabels: AnchoredMcqLabel[] = [];
  const parenRe = /\(([A-Da-d])\)\s*/g;
  let match: RegExpExecArray | null;
  while ((match = parenRe.exec(body)) !== null) {
    const key = match[1]!.toUpperCase();
    if (!/^[A-D]$/.test(key)) continue;
    if (!isAnchoredMcqLabelIndex(body, match.index)) continue;
    parenLabels.push({
      key,
      labelStart: match.index,
      textStart: match.index + match[0].length,
    });
  }
  if (parenLabels.length !== 2) return false;
  const keys = parenLabels.map((label) => label.key).sort().join('');
  if (keys !== 'AB') return false;
  const between = body.slice(parenLabels[0]!.labelStart, parenLabels[1]!.labelStart);
  return (
    /(?:^|\n)\s*OR\s*(?:\n|$)/.test(between) ||
    /[.?!)\]0-9°]\s+OR\s+/.test(between)
  );
}

const SUBQUESTION_START_RE =
  /^(?:complete|which|what|how|why|when|where|suggest|write|explain|name|fill|on which|make|find|calculate|compute|form|arrange|evaluate|identify|state|give|draw|construct)\b/i;

/** Lettered (a)–(d) prompts that are themselves questions, not A–D choices. */
export function optionTextLooksLikeSubquestion(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (trimmed.includes('?')) return true;
  return SUBQUESTION_START_RE.test(trimmed);
}

export function mcqOptionsLookLikeSubquestions(
  options: McqOption[] | null | undefined,
): boolean {
  if (!options || options.length < 2) return false;
  return options.filter((option) => optionTextLooksLikeSubquestion(option.text)).length >= 2;
}

/** Boundary / fallback options safe to treat as real MCQ choices. */
export function mcqBoundaryOptionsAreReliable(
  options: McqOption[] | null | undefined,
  body?: string,
): boolean {
  if (!options || options.length < 2) return false;
  if (mcqOptionsLookTruncated(options)) return false;
  if (mcqOptionsLookLikeSubquestions(options)) return false;
  if (body && bodyLooksLikeNonMcqProveStem(body)) return false;
  return true;
}

function repairStrayTextBraces(text: string): string {
  return text.replace(STRAY_TEXT_BRACE_RE, (_match, inner: string) => `\\text{${inner}}`);
}

/**
 * True when the leading `\(` is closed by the *final* `\)`, i.e. the whole
 * fragment is one span. Naive `startsWith`/`endsWith` cannot tell
 * `\(\(a\)\)` (one span) from `\(a\) \qquad \(b\)` (two spans), and peeling
 * the latter steals the inner closer.
 */
function outerInlineMathSpansWhole(trimmed: string): boolean {
  if (!trimmed.startsWith('\\(') || !trimmed.endsWith('\\)')) return false;

  let depth = 0;
  let i = 0;
  while (i < trimmed.length) {
    if (trimmed.startsWith('\\(', i)) {
      depth += 1;
      i += 2;
      continue;
    }
    if (trimmed.startsWith('\\)', i)) {
      depth -= 1;
      i += 2;
      // Closed the outer span before the end: there is a sibling span after it.
      if (depth === 0) return i === trimmed.length;
      if (depth < 0) return false;
      continue;
    }
    i += 1;
  }
  return false;
}

function unwrapInlineMath(text: string): string {
  const trimmed = text.trim();
  if (outerInlineMathSpansWhole(trimmed)) {
    return trimmed.slice(2, -2).trim();
  }
  return trimmed;
}

/**
 * Peel repeated outer `\(...\)` wrappers (corrector often emits `\(\( (a) … \)\)`).
 * Depth-aware: only peels when the outer `\(` matches the final `\)`, so
 * `\(If \(x < 7\), then \(\text{a}\)\)` never degrades to `… \(\text{a`.
 */
function peelNestedInlineMath(text: string): string {
  let trimmed = text.trim();
  for (let i = 0; i < 6; i += 1) {
    const next = unwrapInlineMath(trimmed);
    if (next === trimmed) break;
    trimmed = next;
  }
  return trimmed;
}

/**
 * Peel a single outer `\(...\)` only when the interior has no other `\(`/`\)`.
 * Corrector per-chunk wraps start with `\(` and end with D's `\)` — peeling
 * those steals D's closer and leaves stray delimiters on A–C.
 */
function unwrapOuterInlineMathIfSingle(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('\\(') || !trimmed.endsWith('\\)')) return trimmed;
  const inner = trimmed.slice(2, -2);
  if (/\\\(|\\\)/.test(inner)) return trimmed;
  return inner.trim();
}

export function sanitizeMcqFragment(text: string): string {
  let result = text.trim();
  // Remove machine figure tokens / captions first so trailing `\)` becomes peelable.
  result = result
    .replace(/\[\s*FIG[_ ]?[\w?]*\s*\]/gi, '')
    .replace(/\s*\\text\{\s*Fig\.?[^}]*\}/gi, '')
    .replace(/\s+Fig(?:ure)?\.?\s*\d+(?:\.\d+)*\s*$/gi, '')
    // Exam provenance tags trail the last option: `… \frac{q}{r} [CBSE 2024]`.
    .replace(/\s*\[\s*(?:CBSE|NCERT|JEE|NEET|ICSE|ISC)\b[^\]]*\]\s*/gi, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  // Drop leftover half-delimiters and brace debris that would make KaTeX
  // reject the fragment, while leaving balanced spans intact.
  for (let i = 0; i < 4; i += 1) {
    const next = stripLatexDebris(
      result.replace(/^\\\s+/, '').replace(/\s+\\$/, '').trim(),
    );
    if (next === result) break;
    result = next;
  }
  result = result.replace(/\s*\\qquad\s*$/i, '').replace(/[ \t]{2,}/g, ' ').trim();
  return stripLatexDebris(result);
}

/**
 * Stem-specific cleanup: fragment hygiene plus removal of a choice label that
 * leaked to the end of the question text.
 */
export function sanitizeMcqStem(text: string): string {
  return stripTrailingChoiceLabel(sanitizeMcqFragment(text));
}

function sanitizeMcqOption(option: McqOption): McqOption {
  return { key: option.key, text: sanitizeMcqFragment(option.text) };
}

function looksLikeMcqRow(content: string): boolean {
  return bodyHasAnchoredMcqLabels(content, 2);
}

const MCQ_CHOICE_KEYS = ['A', 'B', 'C', 'D'] as const;

function nextMcqChoiceKey(key: string): (typeof MCQ_CHOICE_KEYS)[number] | null {
  const index = MCQ_CHOICE_KEYS.indexOf(key.toUpperCase() as (typeof MCQ_CHOICE_KEYS)[number]);
  if (index < 0 || index >= MCQ_CHOICE_KEYS.length - 1) return null;
  return MCQ_CHOICE_KEYS[index + 1];
}

const FIRST_CHOICE_HEADER_RE =
  /^\s*(?:(?:\\\(\s*)+)?(?:\\text\{([A-Da-d])\}|\(([A-Da-d])\)|([A-Da-d])\))/;

function firstChoiceKeyFromChunk(chunk: string): string | null {
  const match = chunk.match(FIRST_CHOICE_HEADER_RE);
  if (!match) return null;
  const key = match[1] || match[2] || match[3];
  return key ? key.toUpperCase() : null;
}

/**
 * Two-column papers put (B) and (C) in one \\qquad chunk, with (C) on the next
 * line. Split only that next-letter header at line start or right after \\qquad
 * — never mid-text `(C)`, `ABC`, or `LCM (a, b, c)`.
 */
function findNextLetterHeaderIndex(chunk: string, nextKey: string): number | null {
  const first = chunk.match(FIRST_CHOICE_HEADER_RE);
  const from = first ? first[0].length : 0;
  const hay = chunk.slice(from);
  const letter = nextKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const header = `\\(${letter}\\)|${letter}\\)|\\\\text\\{${letter}\\}`;
  const re = new RegExp(`(?:\\n[ \\t]*|[ \\t]*\\\\qquad[ \\t]+)(?:${header})`, 'i');
  const match = re.exec(hay);
  if (!match) return null;
  const headerMatch = match[0].match(new RegExp(header, 'i'));
  if (!headerMatch || headerMatch.index == null) return null;
  return from + match.index + headerMatch.index;
}

function peelNextLetterChoiceParts(chunk: string): string[] {
  const parts: string[] = [];
  let remaining = chunk.trim();
  while (remaining) {
    const key = firstChoiceKeyFromChunk(remaining);
    const next = key ? nextMcqChoiceKey(key) : null;
    const hit = next ? findNextLetterHeaderIndex(remaining, next) : null;
    if (hit == null) {
      parts.push(remaining);
      break;
    }
    const head = remaining.slice(0, hit).trim();
    if (head) parts.push(head);
    remaining = remaining.slice(hit).trim();
  }
  return parts.length ? parts : [chunk];
}

function splitMcqParts(content: string): string[] | null {
  const trimmed = content.trim();
  if (!looksLikeMcqRow(trimmed)) return null;

  if (trimmed.includes('\\qquad')) {
    const parts = trimmed
      .split(/\\qquad+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .flatMap((part) => peelNextLetterChoiceParts(part));
    if (parts.length >= 2) return parts;
  }

  // Split only on whitespace/qquad-anchored A–D labels so algebra like
  // `LCM (a, b, c)` is not treated as an option boundary.
  const labels = findAnchoredMcqLabels(trimmed);
  if (labels.length >= 2) {
    const parts: string[] = [];
    if (labels[0].labelStart > 0) {
      const stemPart = trimmed.slice(0, labels[0].labelStart).trim();
      if (stemPart) parts.push(stemPart);
    }
    for (let index = 0; index < labels.length; index += 1) {
      const end = index + 1 < labels.length ? labels[index + 1].labelStart : trimmed.length;
      const part = trimmed.slice(labels[index].labelStart, end).trim();
      if (part) parts.push(part);
    }
    if (parts.length >= 2) return parts;
  }

  const textParts = trimmed
    .split(/\s+(?=\\text\{[a-dA-D]\})/i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (textParts.length >= 2) return textParts;

  return null;
}

function matchLabeledOption(candidate: string): McqOption | null {
  const textMatch = candidate.match(/^\\text\{([a-dA-D])\}\s*(.*)$/s);
  if (textMatch) {
    return sanitizeMcqOption({ key: textMatch[1].toUpperCase(), text: textMatch[2].trim() });
  }

  const parenMatch = candidate.match(/^\(([a-dA-D])\)\s*(.*)$/s);
  if (parenMatch) {
    return sanitizeMcqOption({ key: parenMatch[1].toUpperCase(), text: parenMatch[2].trim() });
  }

  const bareMatch = candidate.match(/^([a-dA-D])\)\s*(.*)$/s);
  if (bareMatch) {
    return sanitizeMcqOption({ key: bareMatch[1].toUpperCase(), text: bareMatch[2].trim() });
  }

  return null;
}

function parseOptionPartFull(part: string): McqOption | null {
  let trimmed = repairStrayTextBraces(peelNestedInlineMath(part));
  // Leftover half-delimiters after nested peels.
  trimmed = sanitizeMcqFragment(trimmed);
  const relabeled = repairStrayTextBraces(peelNestedInlineMath(trimmed));

  const direct = matchLabeledOption(relabeled);
  if (direct) return direct;

  // Corrector also opens a math span before the label: `\( (d) …\) [CBSE 2024]`
  // or `\(\text{b}\) } -x \le -7`. Drop that opener (and its now-orphaned
  // closer) so the label becomes matchable.
  if (relabeled.startsWith('\\(')) {
    const withoutLead = repairStrayTextBraces(stripLatexDebris(relabeled.slice(2)));
    const unwrapped = matchLabeledOption(withoutLead);
    if (unwrapped) return unwrapped;
  }

  return null;
}

function parseOptionPartAtEnd(part: string): { stem: string; option: McqOption } | null {
  const trimmed = repairStrayTextBraces(peelNestedInlineMath(part));

  // Stem + trailing \(A) ... \) — peel wrapper before label match so we don't
  // split inside the delimiter (which leaves "\ -x < -7\)" as option A).
  const wrappedAtEnd = trimmed.match(/^([\s\S]*?)\\\(\s*([\s\S]+?)\\\)\s*$/);
  if (wrappedAtEnd) {
    const maybe = parseOptionPartFull(wrappedAtEnd[2]);
    if (maybe) {
      return {
        stem: sanitizeMcqFragment(wrappedAtEnd[1]),
        option: maybe,
      };
    }
  }

  // Use the last anchored A–D label so mid-stem algebra like `LCM (a, b, c)`
  // (bare `c)`) is never mistaken for the trailing choice.
  const labels = findAnchoredMcqLabels(trimmed);
  if (!labels.length) return null;
  const label = labels[labels.length - 1];
  const text = sanitizeMcqFragment(trimmed.slice(label.textStart));
  if (!text) return null;
  return {
    stem: sanitizeMcqFragment(trimmed.slice(0, label.labelStart)),
    option: { key: label.key, text },
  };
}

export function isMcqBody(body: string): boolean {
  if (!body?.trim()) return false;
  return parseMcqBody(body) !== null;
}

const OPTION_KEYS = ['A', 'B', 'C', 'D'] as const;

/** Peel the last trailing `\(...\)` so stem math like `If \(x < 7\), then \(opt\)` stays intact. */
function peelTrailingInlineMath(part: string): { stem: string; math: string } | null {
  const trimmed = part.trim();
  if (!trimmed.endsWith('\\)')) return null;
  const endClose = trimmed.length - 2;
  let depth = 1;
  let i = endClose - 1;
  let openAt = -1;
  while (i >= 0) {
    if (i >= 1 && trimmed.slice(i - 1, i + 1) === '\\)') {
      depth += 1;
      i -= 2;
      continue;
    }
    if (i >= 1 && trimmed.slice(i - 1, i + 1) === '\\(') {
      depth -= 1;
      if (depth === 0) {
        openAt = i - 1;
        break;
      }
      i -= 2;
      continue;
    }
    i -= 1;
  }
  if (openAt < 0) return null;
  const stem = sanitizeMcqFragment(trimmed.slice(0, openAt));
  const math = sanitizeMcqFragment(peelNestedInlineMath(trimmed.slice(openAt + 2, endClose)));
  if (!stem || !math) return null;
  return { stem, math };
}

/**
 * Azure/corrector sometimes emits MCQ choices as unlabeled math chunks:
 * `If \(x < 7\), then \( -x < -7 \) \qquad \( -x \le -7 \) \qquad …`
 * Assign A–D in order when there are no (a)/(b) labels.
 */
function parseUnlabeledQqquadMcq(content: string): McqParseResult | null {
  if (!content.includes('\\qquad')) return null;
  if (looksLikeMcqRow(content)) return null;

  const parts = content
    .split(/\\qquad+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;

  const options: McqOption[] = [];
  let stem = '';

  const trailing = peelTrailingInlineMath(parts[0]);
  if (
    trailing &&
    trailing.math.length <= 220 &&
    (/\bthen\b\s*$/i.test(trailing.stem) ||
      /[:?]\s*$/.test(trailing.stem) ||
      parts.length >= 3)
  ) {
    stem = trailing.stem;
    options.push({ key: 'A', text: trailing.math });
  }

  if (!options.length) {
    stem = sanitizeMcqFragment(peelNestedInlineMath(parts[0]));
  }

  for (let index = 1; index < parts.length && options.length < 4; index += 1) {
    const text = sanitizeMcqFragment(peelNestedInlineMath(parts[index]));
    if (!text || text.length > 220) return null;
    if (parseOptionPartFull(parts[index])) return null;
    options.push({ key: OPTION_KEYS[options.length], text });
  }

  if (!stem || options.length < 2) return null;

  return {
    stem: sanitizeMcqStem(stem),
    options: options.slice(0, 4),
  };
}

function parseLabeledMcqBody(content: string): McqParseResult | null {
  const parts = splitMcqParts(content);
  if (!parts || parts.length < 2) return null;

  const options: McqOption[] = [];
  let stem = '';

  const first = parseOptionPartAtEnd(parts[0]);
  if (first) {
    stem = first.stem;
    options.push(first.option);
  } else {
    const onlyOption = parseOptionPartFull(parts[0]);
    if (onlyOption) {
      options.push(onlyOption);
    } else {
      // Corrector often emits stem as its own \qquad chunk: \(If \(x < 7\), then\)
      stem = sanitizeMcqFragment(peelNestedInlineMath(parts[0]));
    }
  }

  for (let index = 1; index < parts.length; index += 1) {
    const option = parseOptionPartFull(parts[index]);
    if (!option) return null;
    options.push(option);
  }

  if (options.length < 2) return null;

  const keys = new Set(options.map((option) => option.key));
  if (keys.size !== options.length) return null;
  if (mcqOptionsLookLikeSubquestions(options)) return null;

  return {
    stem: sanitizeMcqStem(stem),
    options: options.slice(0, 4),
  };
}

export function parseMcqBody(body: string): McqParseResult | null {
  if (!body?.trim()) return null;
  if (isInternalChoiceBody(body)) return null;

  const assertionReason = applyAssertionReasonOptions(body);
  if (assertionReason) return assertionReason;

  const content = unwrapOuterInlineMathIfSingle(body.trim());
  return parseLabeledMcqBody(content) ?? parseUnlabeledQqquadMcq(content);
}

export function stripLeadingQuestionNumber(body: string, label?: string): string {
  let result = body.trim();
  if (!result) return result;

  const labelNumber = label?.match(/^(\d+)/)?.[1] ?? null;
  let lastStripped: string | null = null;
  let previous = '';
  while (result !== previous) {
    previous = result;
    const match = /^(\d{1,2})[.)]\s*/.exec(result);
    if (match) {
      const num = match[1]!;
      const allowed =
        (labelNumber != null && num === labelNumber) ||
        (lastStripped != null && num === lastStripped) ||
        (labelNumber == null && lastStripped == null);
      if (allowed) {
        result = result.slice(match[0].length).trimStart();
        lastStripped = num;
        continue;
      }
    }
    if (label) {
      const subPart = label.match(/\((i{1,3}|iv|v|vi{0,3}|ix|x|[a-d])\)$/i);
      if (subPart) {
        const escaped = subPart[1]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const next = result.replace(new RegExp(`^\\(${escaped}\\)\\s*`, 'i'), '');
        if (next !== result) {
          result = next.trimStart();
          continue;
        }
      }
    }
    break;
  }

  return result.trim();
}

export function stripMcqOptionsFromPrompt(
  prompt: string,
  options: McqOption[],
): string {
  if (isInternalChoiceBody(prompt)) return prompt.trim();

  const parsed = parseMcqBody(prompt);
  if (parsed?.stem.trim()) {
    return sanitizeMcqStem(parsed.stem);
  }

  let body = prompt.trim();
  const qquadIndex = body.search(/\\qquad/i);
  if (qquadIndex >= 0) {
    // Cutting mid-expression can leave a dangling `\(` / `\text{` on the stem.
    const candidate = sanitizeMcqStem(body.slice(0, qquadIndex));
    if (candidate.length >= 10) return candidate;
  }

  for (const option of options) {
    const escapedText = option.text.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (escapedText.length > 3) {
      body = body.replace(
        new RegExp(`\\(?${option.key}\\)?\\s*${escapedText}`, 'i'),
        '',
      );
    }
  }

  body = body.replace(/\s*\\qquad[\s\S]*$/i, '');
  // Cut at the first anchored choice label only — never wipe on mid-stem
  // algebra like `LCM (a, b, c)`. Require 2+ labels (same bar as MCQ detection)
  // so a lone `(a)` inside a tuple cannot destroy the stem. If fewer labels
  // exist, leave the body alone (a redundant option in the stem is safer
  // than a destroyed stem).
  const anchored = findAnchoredMcqLabels(body);
  if (anchored.length >= 2 && extractMcqOptionsByLabelBoundaries(body).length >= 2) {
    body = body.slice(0, anchored[0].labelStart);
  }
  const stripped = sanitizeMcqStem(body);
  return stripped.length >= 10 ? stripped : sanitizeMcqStem(prompt);
}

export const ASSERTION_REASON_OPTIONS: McqOption[] = [
  {
    key: 'A',
    text: 'Both Assertion (A) and Reason (R) are true, and Reason (R) is the correct explanation of Assertion (A).',
  },
  {
    key: 'B',
    text: 'Both Assertion (A) and Reason (R) are true, but Reason (R) is NOT the correct explanation of Assertion (A).',
  },
  {
    key: 'C',
    text: 'Assertion (A) is true, but Reason (R) is false.',
  },
  {
    key: 'D',
    text: 'Assertion (A) is false, but Reason (R) is true.',
  },
];

const STATEMENT_NUM_RE = /Statement\s*[–\-]?\s*[12]/i;
const ASSERTION_MARKER_RE = /Assertion\s*\(\s*A\s*\)/i;
const REASON_MARKER_RE = /Reason\s*\(\s*R\s*\)/i;
const HAS_A_MARKER_RE = /\(\s*A\s*\)/;
const HAS_R_MARKER_RE = /\(\s*R\s*\)/;
const AR_RUBRIC_LINE_RE =
  /(?:Both\s+Assertion|Both\s+A\s+and\s+R|Assertion\s*\(\s*A\s*\)\s+is|Statement\s*[–\-]?\s*1\s+is\s+true|correct\s+explanation|ASSERTION[\s\-]*REASON\s+BASED|A\s+true,?\s+R\s+false|A\s+false,?\s+R\s+true)/i;

export function isAssertionReasonBody(body: string): boolean {
  if (!body?.trim()) return false;
  const text = body;

  const classic = ASSERTION_MARKER_RE.test(text) && REASON_MARKER_RE.test(text);
  if (classic) return true;

  // Statement-1 / Statement-2 with both (A) and (R) — covers swapped labels.
  if (STATEMENT_NUM_RE.test(text) && HAS_A_MARKER_RE.test(text) && HAS_R_MARKER_RE.test(text)) {
    return true;
  }

  // Assertion/Reason language with A and R markers even if wording varies.
  const hasAssertionWord = /\bAssertion\b/i.test(text);
  const hasReasonWord = /\bReason\b/i.test(text);
  if (hasAssertionWord && hasReasonWord && HAS_A_MARKER_RE.test(text) && HAS_R_MARKER_RE.test(text)) {
    return true;
  }

  return false;
}

function looksLikeAssertionReasonRubricFragment(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/^ASSERTION[\s\-]*REASON\s+BASED/i.test(trimmed)) return true;
  if (AR_RUBRIC_LINE_RE.test(trimmed) && !/Statement\s*[–\-]?\s*[12]\s*\(/i.test(trimmed)) {
    // Rubric option prose, not the actual Statement-1 (A): … stem.
    if (/^(?:\([a-d]\)|[a-d][.)]|\\text\{[a-d]\})/i.test(trimmed)) return true;
    if (/^(?:Both Assertion|Both\s+A\s+and\s+R|Assertion\s*\(\s*A\s*\)\s+is|Statement\s*[–\-]?\s*1\s+is|A\s+true,?\s+R\s+false|A\s+false,?\s+R\s+true)/i.test(trimmed)) {
      return true;
    }
  }
  return /^(?:\([a-d]\)|[a-d][.)]|\\text\{[a-d]\})\s+(?:Both Assertion|Both\s+A\s+and\s+R|Statement\s*[–\-]?\s*1\s+is|Assertion\s*\(\s*A\s*\)\s+is|A\s+true,?\s+R\s+false|A\s+false,?\s+R\s+true)/i.test(
    trimmed,
  );
}

export function stripAssertionReasonChoiceLines(body: string): string {
  let text = body.replace(/\\qquad+/gi, '\n').replace(/\r\n/g, '\n');

  const chooseMatch = /\bChoose\s*:?\s*\(A\)/i.exec(text);
  if (chooseMatch && chooseMatch.index != null) {
    const tail = text.slice(chooseMatch.index);
    const labels = new Set(
      [...tail.matchAll(/\(([A-D])\)/gi)].map((match) => match[1]!.toUpperCase()),
    );
    if (labels.size >= 2) {
      text = text.slice(0, chooseMatch.index).trim();
    }
  }

  const lines = text.split(/\n/);
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^ASSERTION[\s\-]*REASON\s+BASED/i.test(trimmed)) continue;
    if (looksLikeAssertionReasonRubricFragment(trimmed)) continue;

    if (/^(?:\([a-d]\)|[a-d][.)]|\\text\{[a-d]\})\s+/i.test(trimmed)) {
      const withoutLabel = trimmed
        .replace(/^(?:\([a-d]\)|[a-d][.)]|\\text\{[a-d]\})\s*/i, '')
        .trim();
      // Keep labeled Assertion/Reason/Statement lines; drop rubric choices.
      if (
        /^(?:Assertion|Reason|Statement)\b/i.test(withoutLabel) &&
        !/is\s+true|is\s+false|correct\s+explanation|Both\s+A\s+and\s+R/i.test(withoutLabel)
      ) {
        kept.push(withoutLabel);
      }
      continue;
    }

    kept.push(trimmed);
  }

  let stem = kept.join('\n').trim();
  stem = stem.replace(
    /\s+(?:\([a-d]\)|[a-d][.)]|\\text\{[a-d]\})\s+(?:Both Assertion|Both\s+A\s+and\s+R|Assertion\s*\(\s*A\s*\)\s+is|Statement\s*[–\-]?\s*1\s+is|A\s+true,?\s+R\s+false|A\s+false,?\s+R\s+true)[\s\S]*$/i,
    '',
  );
  stem = stem.replace(/\s*ASSERTION[\s\-]*REASON\s+BASED[\s\S]*?(?=(?:Statement|Assertion|Reason|\d+[.)]\s)|$)/gi, ' ');
  return stem.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

export function applyAssertionReasonOptions(body: string): McqParseResult | null {
  if (!isAssertionReasonBody(body)) return null;
  const stem = stripAssertionReasonChoiceLines(body);
  if (!stem) return null;
  return {
    stem,
    options: ASSERTION_REASON_OPTIONS.map((option) => ({ ...option })),
  };
}

/** Split on anchored (a)/(b)/(c)/(d) (or A./A)) boundaries; ignores algebra like (x-a). */
export function extractMcqOptionsByLabelBoundaries(body: string): McqOption[] {
  if (!body?.trim()) return [];

  // Collapse `\text{a} }` before locating labels, otherwise every slice starts
  // at the stray brace and options become `} -x \le -7` (KaTeX parse error).
  const repaired = repairStrayTextBraces(body);
  const matches = findAnchoredMcqLabels(repaired);
  if (matches.length < 2) return [];

  const options: McqOption[] = [];
  for (let index = 0; index < matches.length; index += 1) {
    const end = index + 1 < matches.length ? matches[index + 1].labelStart : repaired.length;
    const text = sanitizeMcqFragment(
      repaired.slice(matches[index].textStart, end).replace(/\s+/g, ' '),
    ).slice(0, 500);
    if (!text) continue;
    if (options.some((option) => option.key === matches[index].key)) continue;
    options.push({
      key: matches[index].key,
      text: sanitizeMcqFragment(text.replace(/\\qquad.*/i, '').trim()),
    });
  }
  const sliced = options.slice(0, 4);
  return mcqOptionsLookLikeSubquestions(sliced) ? [] : sliced;
}

export function optionTextLooksTruncated(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/[∈∉⊂⊆⊃⊇=<>≤≥+\-*/^\\]\s*$/.test(trimmed)) return true;

  // Half-open intervals like (-7, 11] / [-7, 11) are valid set notation.
  return bracketsLookUnbalanced(trimmed);
}

export function mcqOptionsLookTruncated(options: McqOption[] | null | undefined): boolean {
  if (!options?.length) return false;
  return options.some((option) => optionTextLooksTruncated(option.text));
}

/** True when persisted A–D rows are complete enough to trust instead of re-parsing the stem. */
export function storedMcqOptionsAreUsable(options: McqOption[] | null | undefined): boolean {
  if (!options || options.length < 2) return false;
  if (mcqOptionsLookTruncated(options)) return false;
  return !options.some((option) => {
    const text = option.text.trim();
    if (!text) return true;
    if (/^\\[\s(]/.test(text) || /\\[()]/.test(text)) return true;
    return latexFragmentLooksDamaged(text);
  });
}

export function assertMcqOptionsComplete(
  options: McqOption[] | null | undefined,
): string[] {
  const issues: string[] = [];
  if (!options?.length) {
    issues.push('MCQ options incomplete: missing A–D');
    return issues;
  }

  const byKey = new Map(
    options.map((option) => [option.key.toUpperCase(), option.text] as const),
  );
  for (const key of ['A', 'B', 'C', 'D'] as const) {
    const text = byKey.get(key);
    if (!text?.trim()) {
      issues.push(`MCQ options incomplete: missing ${key}`);
    } else if (optionTextLooksTruncated(text)) {
      issues.push(`MCQ options incomplete: ${key} looks truncated`);
    }
  }
  return issues;
}

export function mergeValidationIssues(
  existing: string[] | null | undefined,
  next: string[],
): string[] | undefined {
  if (!next.length && !existing?.length) return undefined;
  const merged = [...(existing ?? [])];
  for (const issue of next) {
    if (!merged.includes(issue)) merged.push(issue);
  }
  return merged.length ? merged : undefined;
}
