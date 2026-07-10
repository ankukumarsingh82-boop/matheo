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
  let trimmed = repairStrayTextBraces(unwrapInlineMath(part));

  const textMatch = trimmed.match(/^\\text\{([a-dA-D])\}\s*(.*)$/s);
  if (textMatch) {
    return { key: textMatch[1].toUpperCase(), text: textMatch[2].trim() };
  }

  const parenMatch = trimmed.match(/^\(([a-dA-D])\)\s*(.*)$/s);
  if (parenMatch) {
    return { key: parenMatch[1].toUpperCase(), text: parenMatch[2].trim() };
  }

  const bareMatch = trimmed.match(/^([a-dA-D])\)\s*(.*)$/s);
  if (bareMatch) {
    return { key: bareMatch[1].toUpperCase(), text: bareMatch[2].trim() };
  }

  return null;
}

function parseOptionPartAtEnd(part: string): { stem: string; option: McqOption } | null {
  const trimmed = repairStrayTextBraces(unwrapInlineMath(part));

  const patterns = [
    /^([\s\S]*?)\s*\\text\{([a-dA-D])\}\s*(.+)$/s,
    /^([\s\S]*?)\s*\(([a-dA-D])\)\s*(.+)$/s,
    /^([\s\S]*?)\s*\b([a-dA-D])\)\s*(.+)$/s,
  ];

  for (const pattern of patterns) {
    const match = trimmed.match(pattern);
    if (!match) continue;
    const stem = match[1].trim();
    const key = match[2].toUpperCase();
    const text = match[3].trim();
    if (!text) continue;
    return { stem, option: { key, text } };
  }

  return null;
}

export function isMcqBody(body: string): boolean {
  if (!body?.trim()) return false;
  return parseMcqBody(body) !== null;
}

export function parseMcqBody(body: string): McqParseResult | null {
  if (!body?.trim()) return null;

  const content = unwrapInlineMath(body.trim());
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
    if (!onlyOption) return null;
    options.push(onlyOption);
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
    stem,
    options: options.slice(0, 4),
  };
}

export function stripLeadingQuestionNumber(body: string, label?: string): string {
  let result = body.trim();
  if (!result) return result;

  if (label) {
    const numeric = label.match(/^(\d+)/);
    if (numeric) {
      const escaped = numeric[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`^${escaped}[.)]\\s*`, 'i'), '');
    }
    const subPart = label.match(/\((i{1,3}|iv|v|vi{0,3}|ix|x|[a-d])\)$/i);
    if (subPart) {
      const escaped = subPart[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`^\\(${escaped}\\)\\s*`, 'i'), '');
    }
  } else {
    result = result.replace(/^\d+[.)]\s*/, '');
  }

  return result.trim();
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
