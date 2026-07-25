import type { WorksheetQuestionOption } from './worksheet-document';
import {
  applyAssertionReasonOptions,
  extractMcqOptionsByLabelBoundaries,
  latexFragmentLooksDamaged,
  mcqBoundaryOptionsAreReliable,
  mcqOptionsLookTruncated,
  parseMcqBody,
  sanitizeMcqFragment,
} from './mcq-body-parser';

function optionTextFromRow(row: Record<string, unknown>): string {
  const optionField = row.option;
  const optionIsLetter =
    typeof optionField === 'string' && /^[A-D]$/i.test(optionField.trim());

  const candidates = [
    row.text,
    row.option_text,
    row.optionText,
    row.content,
    row.description,
    row.label,
    row.value,
    row.body,
    !optionIsLetter ? optionField : undefined,
  ];

  for (const candidate of candidates) {
    if (candidate == null) continue;
    const text = String(candidate).trim();
    if (text) return text;
  }

  return '';
}

function optionKeyFromRow(row: Record<string, unknown>, index: number): string {
  const key = row.key ?? row.option_key ?? row.optionKey;
  if (typeof key === 'string' && key.trim()) return key.trim().toUpperCase();

  const optionField = row.option;
  if (typeof optionField === 'string' && /^[A-D]$/i.test(optionField.trim())) {
    return optionField.trim().toUpperCase();
  }

  return String.fromCharCode(65 + index);
}

function letterFromObjectKey(key: string): string | null {
  const optionMatch = key.match(/^option[_\s-]?([a-d])$/i)?.[1];
  if (optionMatch) return optionMatch.toUpperCase();
  if (/^[a-d]$/i.test(key)) return key.toUpperCase();
  if (/^[0-3]$/.test(key)) return String.fromCharCode(65 + Number(key));
  return null;
}

function parseOptionsFromMultilineString(value: string): WorksheetQuestionOption[] | undefined {
  const lines = value
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return undefined;

  const options = lines
    .map((line, index) => {
      const match = line.match(/^[([]?([A-D])[)\].]?\s*(.+)$/i);
      if (match) return { key: match[1].toUpperCase(), text: match[2].trim() };
      return { key: String.fromCharCode(65 + index), text: line };
    })
    .filter((row) => row.text);

  return options.length >= 2 ? options.slice(0, 4) : undefined;
}

function parseOptionsValue(options: unknown): WorksheetQuestionOption[] | undefined {
  if (!options) return undefined;

  if (typeof options === 'string') {
    const trimmed = options.trim();
    if (!trimmed) return undefined;
    try {
      return parseOptionsValue(JSON.parse(trimmed));
    } catch {
      return parseOptionsFromMultilineString(trimmed);
    }
  }

  if (Array.isArray(options)) {
    const parsed = options
      .map((entry, index) => {
        if (typeof entry === 'string') {
          const match = entry.match(/^[([]?([A-D])[)\].]?\s*(.+)$/i);
          if (match) return { key: match[1].toUpperCase(), text: match[2].trim() };
          return { key: String.fromCharCode(65 + index), text: entry.trim() };
        }
        if (Array.isArray(entry) && entry.length >= 2) {
          return { key: String(entry[0]).toUpperCase(), text: String(entry[1]).trim() };
        }
        if (entry && typeof entry === 'object') {
          const row = entry as Record<string, unknown>;
          const text = optionTextFromRow(row);
          if (!text) return null;
          return {
            key: optionKeyFromRow(row, index),
            text,
          };
        }
        return null;
      })
      .filter((row): row is WorksheetQuestionOption => Boolean(row?.text));

    return parsed.length ? parsed : undefined;
  }

  if (typeof options === 'object' && options !== null) {
    const obj = options as Record<string, unknown>;
    if (Array.isArray(obj.choices)) return parseOptionsValue(obj.choices);
    if (Array.isArray(obj.options)) return parseOptionsValue(obj.options);
    if (Array.isArray(obj.items)) return parseOptionsValue(obj.items);

    const entries = Object.entries(obj).flatMap(([key, value]) => {
      if (typeof value === 'string') {
        const letter = letterFromObjectKey(key);
        return [[(letter ?? key).toUpperCase(), value] as const];
      }
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const nested = value as Record<string, unknown>;
        const text = optionTextFromRow(nested);
        if (!text) return [];
        const letter = letterFromObjectKey(key);
        return [[(letter ?? key).toUpperCase(), text] as const];
      }
      return [];
    });

    if (entries.length >= 2) {
      return entries.map(([key, text]) => ({ key, text: String(text) }));
    }
  }

  return undefined;
}

export function isMcqQuestionType(questionType?: string | null, kind?: string | null): boolean {
  const raw = String(questionType ?? kind ?? '').toLowerCase();
  return raw === 'mcq';
}

export function extractMcqOptionsFromBody(body: string): WorksheetQuestionOption[] {
  const assertionReason = applyAssertionReasonOptions(body);
  if (assertionReason) return assertionReason.options;

  const parsed = parseMcqBody(body);
  if ((parsed?.options.length ?? 0) >= 2 && !mcqOptionsLookTruncated(parsed!.options)) {
    return parsed!.options;
  }

  const boundary = extractMcqOptionsByLabelBoundaries(body);
  return mcqBoundaryOptionsAreReliable(boundary, body) ? boundary : [];
}

export function parseWorksheetQuestionOptions(
  options: unknown,
  prompt?: string | null,
  questionType?: string | null,
  kind?: string | null,
): WorksheetQuestionOption[] | undefined {
  const parsed = parseOptionsValue(options);
  if (parsed?.length) {
    if (!mcqOptionsLookTruncated(parsed) && !optionsLookDelimiterDamaged(parsed)) {
      return parsed.map((option) => ({
        key: option.key,
        text: sanitizeMcqFragment(option.text),
      }));
    }
    if (prompt?.trim()) {
      const fromBody = extractMcqOptionsFromBody(prompt);
      if (fromBody.length >= 2 && !mcqOptionsLookTruncated(fromBody)) {
        return fromBody.map((option) => ({
          key: option.key,
          text: sanitizeMcqFragment(option.text),
        }));
      }
    }
    return parsed.map((option) => ({
      key: option.key,
      text: sanitizeMcqFragment(option.text),
    }));
  }

  if (prompt?.trim()) {
    const fromBody = extractMcqOptionsFromBody(prompt);
    if (fromBody.length >= 2) {
      return fromBody.map((option) => ({
        key: option.key,
        text: sanitizeMcqFragment(option.text),
      }));
    }
  }

  const isMcq = isMcqQuestionType(questionType, kind);
  if (!isMcq || !prompt?.trim()) return undefined;

  return undefined;
}

function optionsLookDelimiterDamaged(options: WorksheetQuestionOption[]): boolean {
  return options.some((option) => {
    const text = option.text.trim();
    if (/^\\[\s(]/.test(text) || /\\[()]/.test(text)) return true;
    // Leading `}` / unbalanced braces make KaTeX reject the whole option.
    return latexFragmentLooksDamaged(text);
  });
}

export { parseMcqBody };
export { stripLeadingQuestionNumber } from './mcq-body-parser';
