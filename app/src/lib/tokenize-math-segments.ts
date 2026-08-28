/**
 * Split text into math / prose tokens with depth-aware `\(...\)` and `\[...\]`
 * so nested `\(If \(x < 7\), then\)` is one span (non-greedy regex would break).
 */
export function tokenizeMathSegments(src: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  let buf = '';

  const flushBuf = () => {
    if (buf) {
      tokens.push(buf);
      buf = '';
    }
  };

  while (i < src.length) {
    if (src.startsWith('$$', i)) {
      const end = src.indexOf('$$', i + 2);
      if (end >= 0) {
        flushBuf();
        tokens.push(src.slice(i, end + 2));
        i = end + 2;
        continue;
      }
    }

    if (src[i] === '$' && src[i + 1] !== '$') {
      const end = src.indexOf('$', i + 1);
      if (end > i) {
        flushBuf();
        tokens.push(src.slice(i, end + 1));
        i = end + 1;
        continue;
      }
    }

    if (src.startsWith('\\[', i)) {
      const span = takeDelimited(src, i, '\\[', '\\]');
      if (span) {
        flushBuf();
        tokens.push(span.text);
        i = span.end;
        continue;
      }
    }

    if (src.startsWith('\\(', i)) {
      const span = takeDelimited(src, i, '\\(', '\\)');
      if (span) {
        flushBuf();
        tokens.push(span.text);
        i = span.end;
        continue;
      }
    }

    buf += src[i];
    i += 1;
  }

  flushBuf();
  return tokens;
}

/** Depth-aware scan for matching `\(...\)` / `\[...\]` (and similar pairs). */
export function takeDelimited(
  src: string,
  start: number,
  open: string,
  close: string,
): { text: string; end: number } | null {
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
      if (depth === 0) {
        return { text: src.slice(start, i), end: i };
      }
      continue;
    }
    i += 1;
  }
  return null;
}
