const OPENERS = ['$$', '\\[', '\\(', '$'] as const;

function closerFor(opener: string): string {
  if (opener === '$$') return '$$';
  if (opener === '\\[') return '\\]';
  if (opener === '\\(') return '\\)';
  return '$';
}

function openerAt(text: string, index: number): string | null {
  for (const opener of OPENERS) {
    if (text.startsWith(opener, index)) return opener;
  }
  return null;
}

/** Extract delimited KaTeX/LaTeX spans in scan order (`$$`, `\[`, `\(`, `$`). */
export function extractMathSpans(text: string): string[] {
  if (!text) return [];
  const spans: string[] = [];
  let i = 0;
  while (i < text.length) {
    const opener = openerAt(text, i);
    if (!opener) {
      i += 1;
      continue;
    }
    const close = closerFor(opener);
    const contentStart = i + opener.length;
    const closeIdx = text.indexOf(close, contentStart);
    if (closeIdx < 0) {
      i += 1;
      continue;
    }
    spans.push(text.slice(i, closeIdx + close.length));
    i = closeIdx + close.length;
  }
  return spans;
}

export function mathSpanInner(span: string): string {
  if (span.startsWith('$$') && span.endsWith('$$') && span.length >= 4) {
    return span.slice(2, -2).trim();
  }
  if ((span.startsWith('\\[') && span.endsWith('\\]')) || (span.startsWith('\\(') && span.endsWith('\\)'))) {
    return span.slice(2, -2).trim();
  }
  if (span.startsWith('$') && span.endsWith('$') && span.length >= 2) {
    return span.slice(1, -1).trim();
  }
  return span.trim();
}

function compactIndexMap(haystack: string): { compact: string; map: number[] } {
  let compact = '';
  const map: number[] = [];
  for (let i = 0; i < haystack.length; i += 1) {
    if (/\s/.test(haystack[i])) continue;
    map.push(i);
    compact += haystack[i];
  }
  return { compact, map };
}

function findLooseRange(haystack: string, needle: string): { start: number; end: number } | null {
  const compactNeedle = needle.replace(/\s+/g, '');
  if (!compactNeedle) return null;
  const { compact, map } = compactIndexMap(haystack);
  const found = compact.indexOf(compactNeedle);
  if (found < 0) return null;
  const start = map[found];
  const last = map[found + compactNeedle.length - 1];
  if (start == null || last == null) return null;
  return { start, end: last + 1 };
}

/**
 * Ensure every English math span appears verbatim in the rewrite.
 * Returns null when a span cannot be restored (caller must keep English).
 */
export function restoreMathSpans(english: string, candidate: string): string | null {
  const spans = extractMathSpans(english);
  if (spans.length === 0) return candidate ?? '';
  if (typeof candidate !== 'string') return null;

  let result = candidate;
  for (const span of spans) {
    if (result.includes(span)) continue;

    const doubled = span.replace(/\\/g, '\\\\');
    if (doubled !== span && result.includes(doubled)) {
      result = result.replace(doubled, span);
      continue;
    }

    const inner = mathSpanInner(span);
    const range = inner ? findLooseRange(result, inner) : null;
    if (range) {
      result = `${result.slice(0, range.start)}${span}${result.slice(range.end)}`;
      continue;
    }

    return null;
  }

  if (!spans.every((span) => result.includes(span))) return null;
  return result;
}

export function allMathSpansPreserved(english: string, candidate: string): boolean {
  return extractMathSpans(english).every((span) => candidate.includes(span));
}
