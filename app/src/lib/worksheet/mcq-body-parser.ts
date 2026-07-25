export type McqOption = { key: string; text: string };

export type McqParseResult = {
  stem: string;
  options: McqOption[];
};

const MCQ_TEXT_LABEL_RE = /\\text\{[a-dA-D]\}/;
const MCQ_PAREN_LABEL_RE = /\([a-dA-D]\)/gi;
const MCQ_BARE_LABEL_RE = /\b[a-dA-D]\)/g;
const STRAY_TEXT_BRACE_RE = /\\text\{([a-dA-D])\}\s*\}/g;

function repairStrayTextBraces(text: string): string {
  return text.replace(STRAY_TEXT_BRACE_RE, (_match, inner: string) => `\\text{${inner}}`);
}

function unwrapInlineMath(text: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith('\\(') && trimmed.endsWith('\\)')) {
    return trimmed.slice(2, -2).trim();
  }
  return trimmed;
}

/** Peel repeated outer `\(...\)` wrappers (corrector often emits `\(\( (a) … \)\)`). */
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
    .replace(/\[FIG_\d+\]/gi, '')
    .replace(/\[FIG\]/gi, '')
    .replace(/\s*\\text\{\s*Fig\.?[^}]*\}/gi, '')
    .replace(/\s+Fig(?:ure)?\.?\s*\d+(?:\.\d+)*\s*$/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  // Strip matched or leftover inline-math delimiters from option fragments.
  for (let i = 0; i < 4; i += 1) {
    const next = result
      .replace(/^\\\(\s*/, '')
      .replace(/\s*\\\)$/, '')
      .replace(/^\\\s+/, '')
      .replace(/\s+\\$/, '')
      .trim();
    if (next === result) break;
    result = next;
  }
  result = result.replace(/\s*\\qquad\s*$/i, '').replace(/[ \t]{2,}/g, ' ').trim();
  return result;
}

function sanitizeMcqOption(option: McqOption): McqOption {
  return { key: option.key, text: sanitizeMcqFragment(option.text) };
}

function looksLikeMcqRow(content: string): boolean {
  if (MCQ_TEXT_LABEL_RE.test(content)) return true;
  const parenLabels = content.match(MCQ_PAREN_LABEL_RE) ?? [];
  if (parenLabels.length >= 2) return true;
  const bareLabels = content.match(MCQ_BARE_LABEL_RE) ?? [];
  return bareLabels.length >= 2;
}

function splitMcqParts(content: string): string[] | null {
  const trimmed = content.trim();
  if (!looksLikeMcqRow(trimmed)) return null;

  if (trimmed.includes('\\qquad')) {
    const parts = trimmed
      .split(/\\qquad+/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length >= 2) return parts;
  }

  const parenParts = trimmed
    .split(/\s+(?=\([a-dA-D]\)\s|\b[a-dA-D]\)\s)/i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parenParts.length >= 2) return parenParts;

  const textParts = trimmed
    .split(/\s+(?=\\text\{[a-dA-D]\})/i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (textParts.length >= 2) return textParts;

  return null;
}

function parseOptionPartFull(part: string): McqOption | null {
  let trimmed = repairStrayTextBraces(peelNestedInlineMath(part));
  // Leftover half-delimiters after nested peels.
  trimmed = sanitizeMcqFragment(trimmed);
  const relabeled = repairStrayTextBraces(peelNestedInlineMath(trimmed));

  const textMatch = relabeled.match(/^\\text\{([a-dA-D])\}\s*(.*)$/s);
  if (textMatch) {
    return sanitizeMcqOption({ key: textMatch[1].toUpperCase(), text: textMatch[2].trim() });
  }

  const parenMatch = relabeled.match(/^\(([a-dA-D])\)\s*(.*)$/s);
  if (parenMatch) {
    return sanitizeMcqOption({ key: parenMatch[1].toUpperCase(), text: parenMatch[2].trim() });
  }

  const bareMatch = relabeled.match(/^([a-dA-D])\)\s*(.*)$/s);
  if (bareMatch) {
    return sanitizeMcqOption({ key: bareMatch[1].toUpperCase(), text: bareMatch[2].trim() });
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

  const patterns = [
    /^([\s\S]*?)\s*\\text\{([a-dA-D])\}\s*(.+)$/s,
    /^([\s\S]*?)\s*\(([a-dA-D])\)\s*(.+)$/s,
    /^([\s\S]*?)\s*\b([a-dA-D])\)\s*(.+)$/s,
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    const stem = sanitizeMcqFragment(match[1]);
    const key = match[2].toUpperCase();
    const text = sanitizeMcqFragment(match[3]);
    if (!text) continue;
    return { stem, option: { key, text } };
  }

  return null;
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
    stem,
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

  return {
    stem: sanitizeMcqFragment(stem),
    options: options.slice(0, 4),
  };
}

export function parseMcqBody(body: string): McqParseResult | null {
  if (!body?.trim()) return null;

  const content = unwrapOuterInlineMathIfSingle(body.trim());
  return parseLabeledMcqBody(content) ?? parseUnlabeledQqquadMcq(content);
}

export function stripLeadingQuestionNumber(body: string, label?: string): string {
  let result = body.trim();
  if (!result) return result;

  let previous = '';
  while (result !== previous) {
    previous = result;
    if (label) {
      const numeric = label.match(/^(\d+)/);
      if (numeric) {
        const escaped = numeric[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // Allow "14.The" (no space) as well as "14. The" / "14) The".
        result = result.replace(new RegExp(`^${escaped}[.)]\\s*`, 'i'), '');
      }
      const subPart = label.match(/\((i{1,3}|iv|v|vi{0,3}|ix|x|[a-d])\)$/i);
      if (subPart) {
        const escaped = subPart[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        result = result.replace(new RegExp(`^\\(${escaped}\\)\\s*`, 'i'), '');
      }
    }
    // Always peel a leading N. / N) — covers double "14. 14.The" and missing labels.
    result = result.replace(/^\d+[.)]\s*/, '');
    result = result.trim();
  }

  return result;
}

export function stripMcqOptionsFromPrompt(
  prompt: string,
  options: McqOption[],
): string {
  const parsed = parseMcqBody(prompt);
  if (parsed?.stem.trim()) {
    return parsed.stem.trim();
  }

  let body = prompt.trim();
  const qquadIndex = body.search(/\\qquad/i);
  if (qquadIndex >= 0) {
    const candidate = body.slice(0, qquadIndex).trim();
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
  body = body.replace(/\s*(?:\(?[a-dA-D]\)|\b[a-dA-D]\))[^\n]*/gi, '');
  const stripped = body.trim();
  return stripped.length >= 10 ? stripped : prompt.trim();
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

export function isAssertionReasonBody(body: string): boolean {
  if (!body?.trim()) return false;
  return /Assertion\s*\(\s*A\s*\)/i.test(body) && /Reason\s*\(\s*R\s*\)/i.test(body);
}

export function stripAssertionReasonChoiceLines(body: string): string {
  const lines = body.split(/\n/);
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(?:\([a-d]\)|[a-d][.)]|\\text\{[a-d]\})\s+/i.test(trimmed)) {
      const withoutLabel = trimmed
        .replace(/^(?:\([a-d]\)|[a-d][.)]|\\text\{[a-d]\})\s*/i, '')
        .trim();
      if (/^(?:Assertion|Reason)\b/i.test(withoutLabel)) {
        kept.push(line);
      }
      continue;
    }
    kept.push(line);
  }

  let stem = kept.join('\n').trim();
  stem = stem.replace(
    /\s+(?:\([a-d]\)|[a-d][.)]|\\text\{[a-d]\})\s+(?:Both Assertion|Assertion\s*\(\s*A\s*\)\s+is)[\s\S]*$/i,
    '',
  );
  return stem.trim();
}

export function applyAssertionReasonOptions(body: string): McqParseResult | null {
  if (!isAssertionReasonBody(body)) return null;
  return {
    stem: stripAssertionReasonChoiceLines(body),
    options: ASSERTION_REASON_OPTIONS.map((option) => ({ ...option })),
  };
}

/** Split on (a)/(b)/(c)/(d) (or A./A)) boundaries so nested intervals like (-7, 11) stay intact. */
export function extractMcqOptionsByLabelBoundaries(body: string): McqOption[] {
  if (!body?.trim()) return [];

  const collect = (labelRe: RegExp): McqOption[] => {
    const matches: Array<{ key: string; labelStart: number; textStart: number }> = [];
    const re = new RegExp(labelRe.source, labelRe.flags.includes('g') ? labelRe.flags : `${labelRe.flags}g`);
    let match: RegExpExecArray | null;
    while ((match = re.exec(body)) !== null) {
      const key = String(match[1] ?? '').toUpperCase();
      if (!/^[A-D]$/.test(key)) continue;
      matches.push({
        key,
        labelStart: match.index,
        textStart: match.index + match[0].length,
      });
    }
    if (matches.length < 2) return [];

    const options: McqOption[] = [];
    for (let index = 0; index < matches.length; index += 1) {
      const end = index + 1 < matches.length ? matches[index + 1].labelStart : body.length;
      const text = sanitizeMcqFragment(
        body.slice(matches[index].textStart, end).replace(/\s+/g, ' '),
      ).slice(0, 500);
      if (!text) continue;
      if (options.some((option) => option.key === matches[index].key)) continue;
      options.push({ key: matches[index].key, text });
    }
    return options.slice(0, 4);
  };

  const paren = collect(/\(([A-Da-d])\)\s*/g);
  if (paren.length >= 2) {
    return paren.map((option) => ({
      ...option,
      text: sanitizeMcqFragment(option.text.replace(/\\qquad.*/i, '').trim()),
    }));
  }

  const lineStart = collect(/(?:^|\n)\s*([A-Da-d])[.)]\s*/g);
  if (lineStart.length >= 2) return lineStart;

  return collect(/\b([A-Da-d])[.)]\s*/g);
}

export function optionTextLooksTruncated(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/[∈∉⊂⊆⊃⊇=<>≤≥+\-*/^\\]\s*$/.test(trimmed)) return true;

  let paren = 0;
  let bracket = 0;
  for (const ch of trimmed) {
    if (ch === '(') paren += 1;
    else if (ch === ')') paren -= 1;
    else if (ch === '[') bracket += 1;
    else if (ch === ']') bracket -= 1;
    if (paren < 0 || bracket < 0) return true;
  }
  return paren !== 0 || bracket !== 0;
}

export function mcqOptionsLookTruncated(options: McqOption[] | null | undefined): boolean {
  if (!options?.length) return false;
  return options.some((option) => optionTextLooksTruncated(option.text));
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
