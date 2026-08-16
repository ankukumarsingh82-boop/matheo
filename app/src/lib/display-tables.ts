/**
 * Split worksheet/question text into prose vs data tables.
 *
 * Extracts store tables as markdown, LaTeX tabular/array, or mashed class-section
 * rows. MathText must not send those through KaTeX (letters become italic
 * variables: "Class" → "𝐶 𝑙 𝑎 𝑠 𝑠").
 */

export type DisplayTable = {
  rows: string[][];
  headerRow: boolean;
};

export type DisplaySegment =
  | { type: 'text'; value: string }
  | { type: 'table'; table: DisplayTable };

const CLASS_LEVEL = String.raw`(?:XII|XI|VIII|VII|VI|IX|IV|III|II|X|V|I|1[0-2]|[6-9])`;
const CLASS_CODE = String.raw`${CLASS_LEVEL}-[A-Z]`;
const CLASS_HEADER_RE = new RegExp(String.raw`\bClass(?:\s+${CLASS_CODE}){2,}`, 'gi');
const CLASS_SECTION_HYPHEN_RE = new RegExp(String.raw`\b(${CLASS_LEVEL})\s*-\s*([A-Z])\b`, 'gi');
const TABLE_LABEL_RE = new RegExp(
  String.raw`\b(Absent|Present|Marks|Frequency|Number|Boys|Girls|Total|Students)\b\s+((?:\d+(?:\.\d+)?\s+)+\d+(?:\.\d+)?)`,
  'gi',
);
const GLUED_CLASS_HEADER_RE = new RegExp(String.raw`\bClass(?=${CLASS_CODE})((?:${CLASS_CODE})+)`, 'gi');
const CLASS_CODE_RE = new RegExp(CLASS_CODE, 'gi');
const DUPLICATE_CLASS_HEADER_RE = new RegExp(
  String.raw`(\bClass(?:\s+${CLASS_CODE}){2,})(?:\s+\1)+`,
  'gi',
);

const PICTOGRAPH_ICON_CMD = String.raw`\\(?:star|bullet)`;
const PICTOGRAPH_GAP = String.raw`(?:\\[ ,]|~|\s)*`;
const PICTOGRAPH_MATH_SPAN_RE = new RegExp(
  String.raw`\\\(${PICTOGRAPH_GAP}(?:${PICTOGRAPH_ICON_CMD}${PICTOGRAPH_GAP})+\\\)`,
  'g',
);

/** Turn `\(\star\ \star\)` / `\(\bullet\)` icon runs into ● so KaTeX does not italicize them. */
export function rewritePictographIcons(text: string): string {
  return text.replace(PICTOGRAPH_MATH_SPAN_RE, (span) => {
    const count = span.match(/\\(?:star|bullet)/gi)?.length ?? 0;
    return count > 0 ? '●'.repeat(count) : span;
  });
}

export function normalizeTableSource(text: string): string {
  let s = text.replace(/\r\n?/g, '\n').normalize('NFKC');
  s = s.replace(/[\u2212\u2013\u2014]/g, '-');
  s = s.replace(CLASS_SECTION_HYPHEN_RE, '$1-$2');
  s = s.replace(GLUED_CLASS_HEADER_RE, (_m, codes: string) => {
    const parts = codes.match(CLASS_CODE_RE) ?? [];
    return `Class ${parts.join(' ')}`;
  });
  s = s.replace(DUPLICATE_CLASS_HEADER_RE, '$1');
  return rewritePictographIcons(s);
}

/** Cells that must not go through formatMathText (tallies, icons, class codes, blanks). */
export function isPlainTableCell(cell: string): boolean {
  const t = cell.trim();
  if (!t) return true;
  if (/^_{2,}$|^—+$|^-+$|^______$/.test(t)) return true;
  if (/^(?:\|{2,}\/?\s*)+$/.test(t)) return true;
  if (/^[●•]+$/.test(t)) return true;
  if (new RegExp(String.raw`^${CLASS_CODE}$`, 'i').test(t)) return true;
  return false;
}

export function isTableMarkupLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/^\[TABLE\]/i.test(t) || /^\[\/TABLE\]/i.test(t)) return true;
  if (
    /\\begin\{(?:tabular\*?|array)\}|\\end\{(?:tabular\*?|array)\}|\\hline|\\cline\b/.test(t)
  ) {
    return true;
  }
  if (t.includes('&') && /\\\\\s*$/.test(t)) return true;
  if (isMarkdownSeparator(t)) return true;
  if (parseTallyHeader(t) || parseTallyDataRow(t)) return true;
  if (parsePictographHeader(t) || parsePictographRow(t)) return true;
  if (parsePipeRow(t) && (t.includes('|') && countUnescapedPipes(t) >= 2)) return true;
  if (new RegExp(String.raw`^Class(?:\s+${CLASS_CODE}){2,}\s*$`, 'i').test(t)) return true;
  if (/^(Absent|Present|Frequency|Marks)\s+(?:\d+(?:\.\d+)?\s+)+\d+(?:\.\d+)?\s*$/i.test(t)) {
    return true;
  }
  return false;
}

export function splitDisplaySegments(text: string): DisplaySegment[] {
  const src = normalizeTableSource(text ?? '');
  if (!src.trim()) return src ? [{ type: 'text', value: src }] : [];

  const lines = src.split('\n');
  const segments: DisplaySegment[] = [];
  let textBuf: string[] = [];

  const flushText = () => {
    const joined = textBuf.join('\n');
    textBuf = [];
    if (!joined) return;
    segments.push(...splitInlineClassTables(joined));
  };

  let i = 0;
  while (i < lines.length) {
    const wrapped = tryConsumeTableWrapper(lines, i);
    if (wrapped) {
      if (wrapped.prefix) textBuf.push(wrapped.prefix);
      flushText();
      segments.push({ type: 'table', table: wrapped.table });
      if (wrapped.suffix.trim()) textBuf.push(wrapped.suffix.replace(/^\n+/, ''));
      i = wrapped.nextIndex;
      continue;
    }

    const latexTable = tryConsumeLatexTable(lines, i);
    if (latexTable) {
      if (latexTable.prefix) textBuf.push(latexTable.prefix);
      flushText();
      segments.push({ type: 'table', table: latexTable.table });
      if (latexTable.suffix.trim()) textBuf.push(latexTable.suffix.replace(/^\n+/, ''));
      i = latexTable.nextIndex;
      continue;
    }

    const md = tryConsumeMarkdown(lines, i);
    if (md) {
      flushText();
      segments.push({ type: 'table', table: md.table });
      i = md.nextIndex;
      continue;
    }

    const tally = tryConsumeTallyFrequency(lines, i);
    if (tally) {
      flushText();
      segments.push({ type: 'table', table: tally.table });
      i = tally.nextIndex;
      continue;
    }

    const pictograph = tryConsumePictograph(lines, i);
    if (pictograph) {
      flushText();
      segments.push({ type: 'table', table: pictograph.table });
      i = pictograph.nextIndex;
      continue;
    }

    const grid = tryConsumeWhitespaceGrid(lines, i);
    if (grid) {
      flushText();
      segments.push({ type: 'table', table: grid.table });
      i = grid.nextIndex;
      continue;
    }

    textBuf.push(lines[i] ?? '');
    i += 1;
  }

  flushText();
  return mergeAdjacentText(segments);
}

function splitInlineClassTables(text: string): DisplaySegment[] {
  const segments: DisplaySegment[] = [];
  let remaining = text;

  while (remaining.length) {
    const found = extractInlineClassTable(remaining);
    if (!found) {
      segments.push({ type: 'text', value: remaining });
      break;
    }
    if (found.before) segments.push({ type: 'text', value: found.before });
    segments.push({ type: 'table', table: found.table });
    remaining = found.after;
  }

  return segments.filter((seg) => seg.type === 'table' || seg.value.length > 0);
}

function extractInlineClassTable(
  text: string,
): { before: string; table: DisplayTable; after: string } | null {
  CLASS_HEADER_RE.lastIndex = 0;
  const headerMatch = CLASS_HEADER_RE.exec(text);
  if (!headerMatch) return null;

  const headerCells = headerMatch[0].trim().split(/\s+/);
  if (headerCells.length < 4) return null;

  const expectedNums = headerCells.length - 1;
  const searchFrom = headerMatch.index + headerMatch[0].length;
  TABLE_LABEL_RE.lastIndex = searchFrom;
  const labelMatch = TABLE_LABEL_RE.exec(text);
  if (!labelMatch || labelMatch.index > searchFrom + 80) return null;

  const numbers = labelMatch[2].trim().split(/\s+/);
  if (numbers.length < expectedNums) return null;

  const rows: string[][] = [
    headerCells,
    [labelMatch[1], ...numbers.slice(0, expectedNums)],
  ];

  let end = labelMatch.index + labelMatch[0].length;
  TABLE_LABEL_RE.lastIndex = end;
  let extra = TABLE_LABEL_RE.exec(text);
  while (extra && extra.index <= end + 24) {
    const extraNums = extra[2].trim().split(/\s+/);
    if (extraNums.length < expectedNums) break;
    rows.push([extra[1], ...extraNums.slice(0, expectedNums)]);
    end = extra.index + extra[0].length;
    TABLE_LABEL_RE.lastIndex = end;
    extra = TABLE_LABEL_RE.exec(text);
  }

  return {
    before: text.slice(0, headerMatch.index).replace(/\s+$/g, ' ').trimEnd(),
    table: { rows, headerRow: true },
    after: text.slice(end).replace(/^\s+/g, ' ').trimStart(),
  };
}

function tryConsumeTableWrapper(
  lines: string[],
  i: number,
): { prefix: string; table: DisplayTable; suffix: string; nextIndex: number } | null {
  const startLine = lines[i] ?? '';
  const startAt = startLine.search(/\[TABLE\]/i);
  if (startAt < 0) return null;
  const prefix = startLine.slice(0, startAt);
  let buf = startLine.slice(startAt);
  let j = i;
  while (!/\[\/TABLE\]/i.test(buf) && j + 1 < lines.length) {
    j += 1;
    buf += `\n${lines[j]}`;
  }
  const endMatch = buf.match(/\[\/TABLE\]/i);
  if (!endMatch || endMatch.index == null) return null;
  const inner = buf.slice('[TABLE]'.length, endMatch.index).trim();
  const suffix = buf.slice(endMatch.index + endMatch[0].length);
  const innerLines = inner.split('\n');
  const md = tryConsumeMarkdown(innerLines, 0);
  const tally = md ? null : tryConsumeTallyFrequency(innerLines, 0);
  const grid = md || tally ? null : tryConsumeWhitespaceGrid(innerLines, 0);
  const pictograph = md || tally || grid ? null : tryConsumePictograph(innerLines, 0);
  const table = md?.table ?? tally?.table ?? grid?.table ?? pictograph?.table;
  if (!table) return null;
  return { prefix, table, suffix, nextIndex: j + 1 };
}

function parsePictographHeader(line: string): string[] | null {
  const t = line.trim();
  if (!t) return null;
  const slashParts = t.split(/\s*[/|]\s*/).map((part) => part.trim()).filter(Boolean);
  if (
    slashParts.length === 2 &&
    /activity|category|item|sweet|class|name/i.test(slashParts[0]) &&
    /symbol|tally|frequency|number|count|students/i.test(slashParts[1])
  ) {
    return slashParts;
  }
  const spaced = t.match(/^(activity|category|item)\s+(.+)$/i);
  if (spaced && /symbol|tally|frequency|number|count/i.test(spaced[2])) {
    return [spaced[1], spaced[2].trim()];
  }
  return null;
}

function tryConsumePictograph(
  lines: string[],
  i: number,
): { table: DisplayTable; nextIndex: number } | null {
  const headerLine = (lines[i] ?? '').trim();
  let start = i;
  let header: string[] = ['Category', 'Symbols'];
  const parsedHeader = parsePictographHeader(headerLine);
  if (parsedHeader) {
    header = parsedHeader;
    start = i + 1;
  }

  const rows: string[][] = [header];
  let j = start;
  while (j < lines.length) {
    const parsed = parsePictographRow(lines[j] ?? '');
    if (!parsed) break;
    rows.push(parsed);
    j += 1;
  }
  if (rows.length < 3) return null;
  return { table: { rows, headerRow: true }, nextIndex: j };
}

function countPictographIcons(rest: string): number {
  const t = rest.trim();
  if (!t) return 0;
  const latex = t.match(/\\(?:star|bullet)/gi);
  if (latex?.length) {
    const leftover = t.replace(/\\\(|\\\)|\\(?:star|bullet)|\\[ ,]|~|\s/g, '');
    if (!leftover) return latex.length;
  }
  const compact = t.replace(/\s+/g, '');
  if (/^[●•○*∙G]{1,16}$/i.test(compact)) return compact.length;
  const tokens = t.split(/\s+/).filter(Boolean);
  if (
    tokens.length >= 1 &&
    tokens.every((token) => token === tokens[0] && /^[●•○*∙G]{1,2}$/i.test(token))
  ) {
    return tokens.reduce((n, token) => n + token.length, 0);
  }
  return 0;
}

function parsePictographRow(line: string): [string, string] | null {
  const t = line.trim();
  if (!t || /[?:]$/.test(t) || /:\s/.test(t)) return null;

  let label = '';
  let rest = '';
  const dashed = t.match(/^(.{1,40}?)\s*[—–\-]\s+(.+)$/);
  if (dashed) {
    label = dashed[1].trim();
    rest = dashed[2].trim();
  } else {
    const spaced = t.match(/^([A-Za-z][A-Za-z']{0,24}(?:\s+[A-Za-z][A-Za-z']{0,24}){0,2})\s+(\S.*)$/);
    if (!spaced) return null;
    label = spaced[1].trim();
    rest = spaced[2].trim();
  }
  if (!label || lineLooksLikeSentence(label)) return null;
  const count = countPictographIcons(rest);
  if (count < 1) return null;
  return [label, '●'.repeat(count)];
}

function parseTallyHeader(line: string): string[] | null {
  const t = line.trim();
  if (!t) return null;
  const match = t.match(
    /^(.+?)\s+(Tally(?:\s+Marks?)?)\s+(Number(?:\s+of\s+\w+)?|Frequency|Count)$/i,
  );
  if (!match) return null;
  const label = match[1].trim();
  if (!label || /[?:]$/.test(label)) return null;
  return [label, match[2].trim(), match[3].trim()];
}

function parseTallyDataRow(line: string): [string, string, string] | null {
  const t = line.trim();
  if (!t || /[?:]$/.test(t)) return null;
  const protectedLine = protectTallyRuns(t);
  if (!protectedLine.tallies.length) return null;
  const remainder = protectedLine.text
    .replace(/@@TALLY\d+@@/g, ' ')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parsed = remainder.match(/^(.+?)\s+(\d+|_{3,}|—+|______)$/);
  if (!parsed) return null;
  const label = parsed[1].trim();
  if (!label || lineLooksLikeSentence(label) || /[?:]$/.test(label)) return null;
  if (label.split(/\s+/).length > 6) return null;
  const tally = protectedLine.tallies.join(' ');
  return [label, tally, parsed[2]];
}

function tryConsumeTallyFrequency(
  lines: string[],
  i: number,
): { table: DisplayTable; nextIndex: number } | null {
  const header = parseTallyHeader(lines[i] ?? '');
  if (!header) return null;
  const rows: string[][] = [header];
  let j = i + 1;
  while (j < lines.length) {
    const next = parseTallyDataRow(lines[j] ?? '');
    if (!next) break;
    rows.push(next);
    j += 1;
  }
  if (rows.length < 3) return null;
  return { table: { rows, headerRow: true }, nextIndex: j };
}

function countUnescapedPipes(line: string): number {
  let count = 0;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '\\' && line[i + 1] === '|') {
      i += 1;
      continue;
    }
    if (line[i] === '|') count += 1;
  }
  return count;
}

function splitUnescapedPipes(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '\\' && line[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (line[i] === '|') {
      cells.push(current);
      current = '';
      continue;
    }
    current += line[i];
  }
  cells.push(current);
  return cells;
}

function protectTallyRuns(line: string): { text: string; tallies: string[] } {
  const tallies: string[] = [];
  const text = line.replace(/\|{3,}\/?/g, (match) => {
    tallies.push(match);
    return `@@TALLY${tallies.length - 1}@@`;
  });
  return { text, tallies };
}

function restoreTallies(cell: string, tallies: string[]): string {
  return cell.replace(/@@TALLY(\d+)@@/g, (_m, idx) => tallies[Number(idx)] ?? '');
}

const LATEX_TABLE_BEGIN_RE = /\\begin\{(tabular\*?|array)\}/;

function tryConsumeLatexTable(
  lines: string[],
  i: number,
): { prefix: string; table: DisplayTable; suffix: string; nextIndex: number } | null {
  const startLine = lines[i] ?? '';
  let searchIdx = i;
  let searchLine = startLine;
  let prefix = '';
  let displayWrapped = false;

  const openAtEnd = startLine.match(/^(.*?)(\\\[|\$\$)\s*$/);
  if (openAtEnd && i + 1 < lines.length && LATEX_TABLE_BEGIN_RE.test(lines[i + 1] ?? '')) {
    prefix = openAtEnd[1];
    displayWrapped = true;
    searchIdx = i + 1;
    searchLine = lines[i + 1] ?? '';
  }

  const startAt = searchLine.search(LATEX_TABLE_BEGIN_RE);
  if (startAt < 0) return null;

  const envMatch = searchLine.slice(startAt).match(/^\\begin\{(tabular\*?|array)\}/);
  if (!envMatch) return null;
  const envName = envMatch[1];
  const endRe = new RegExp(`\\\\end\\{${envName.replace('*', '\\*')}\\}`);

  if (!displayWrapped) {
    prefix += searchLine.slice(0, startAt);
    const stripped = prefix.replace(/(\\\[|\$\$)\s*$/, '');
    if (stripped !== prefix) displayWrapped = true;
    prefix = stripped;
  }

  let buf = searchLine.slice(startAt);
  let j = searchIdx;
  while (!endRe.test(buf) && j + 1 < lines.length) {
    j += 1;
    buf += `\n${lines[j]}`;
  }

  const endMatch = buf.match(endRe);
  if (!endMatch || endMatch.index == null) return null;

  const env = buf.slice(0, endMatch.index + endMatch[0].length);
  let suffix = buf.slice(endMatch.index + endMatch[0].length);
  suffix = suffix.replace(/^\s*(\\\]|\$\$)/, '');
  if (
    displayWrapped &&
    !suffix.trim() &&
    j + 1 < lines.length &&
    /^\s*(\\\]|\$\$)\s*$/.test(lines[j + 1] ?? '')
  ) {
    j += 1;
  }

  const table = parseLatexTableEnv(env);
  if (!table) return null;
  return { prefix, table, suffix, nextIndex: j + 1 };
}

function parseLatexTableEnv(env: string): DisplayTable | null {
  const begin = env.match(/^\\begin\{(tabular\*?|array)\}/);
  if (!begin) return null;
  const kind = begin[1];
  const starred = kind === 'tabular*';
  let i = begin[0].length;
  i = skipWs(env, i);
  if (env[i] === '[') {
    const close = env.indexOf(']', i + 1);
    if (close < 0) return null;
    i = close + 1;
    i = skipWs(env, i);
  }
  if (env[i] !== '{') return null;
  const firstGroup = takeGroup(env, i);
  if (!firstGroup) return null;
  i = firstGroup.end;
  if (starred) {
    i = skipWs(env, i);
    if (env[i] !== '{') return null;
    const second = takeGroup(env, i);
    if (!second) return null;
    i = second.end;
  }

  const endMatch = env.match(new RegExp(`\\\\end\\{${kind.replace('*', '\\*')}\\}$`));
  if (!endMatch || endMatch.index == null) return null;
  const body = env.slice(i, endMatch.index);
  const rows = parseLatexRows(body);
  if (rows.length < 2 || (rows[0]?.length ?? 0) < 2) return null;
  return { rows, headerRow: rowLooksLikeHeader(rows[0]) };
}

function parseLatexRows(body: string): string[][] {
  const stripped = body
    .replace(/\\(?:hline|toprule|midrule|bottomrule)\b/g, '')
    .replace(/\\cline\{[^}]*\}/g, '');
  return stripped
    .split(/\\\\(?:\[[^\]]*\])?/)
    .map((row) => row.trim())
    .filter((row) => row.length > 0)
    .map((row) => row.split('&').map(cleanLatexCell))
    .filter((row) => row.some((cell) => cell.length > 0));
}

function cleanLatexCell(cell: string): string {
  let s = cell.trim();
  s = s.replace(/\\multicolumn\{\d+\}\{[^}]*\}\{([\s\S]*?)\}/g, '$1');
  s = s.replace(/\\(?:textbf|textit|mathrm|mathbf|textrm|textup|text)\s*\{([^{}]*)\}/g, '$1');
  s = s.replace(/\\(?:centering|raggedright|raggedleft)\b/g, '');
  s = s.replace(/\\[hv]space\{[^}]*\}/g, '');
  s = s.replace(/\\(?:quad|qquad|,)/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function tryConsumeMarkdown(
  lines: string[],
  i: number,
): { table: DisplayTable; nextIndex: number } | null {
  const first = parsePipeRow(lines[i] ?? '');
  if (!first || first.length < 2) return null;

  const rows: string[][] = [first];
  let j = i + 1;
  if (j < lines.length && isMarkdownSeparator(lines[j] ?? '')) {
    j += 1;
  }
  while (j < lines.length) {
    const next = parsePipeRow(lines[j] ?? '');
    if (!next || next.length !== first.length) break;
    rows.push(next);
    j += 1;
  }
  if (rows.length < 2) return null;
  return { table: { rows, headerRow: true }, nextIndex: j };
}

function parsePipeRow(line: string): string[] | null {
  const t = line.trim();
  if (!t.includes('|')) return null;
  const protectedLine = protectTallyRuns(t);
  if (countUnescapedPipes(protectedLine.text) < 2 && !/^\|/.test(protectedLine.text)) return null;
  let cells = splitUnescapedPipes(protectedLine.text);
  const raw = protectedLine.text.trim();
  if (raw.startsWith('|')) cells = cells.slice(1);
  if (raw.endsWith('|')) cells = cells.slice(0, -1);
  const trimmed = cells.map((c) => restoreTallies(c.trim(), protectedLine.tallies));
  if (trimmed.length < 2) return null;
  if (trimmed.every((c) => /^:?-{2,}:?$/.test(c))) return null;
  return trimmed;
}

function isMarkdownSeparator(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(t)) return true;
  const cells = t.split('|').map((c) => c.trim()).filter((c, idx, arr) => {
    if (c) return true;
    return idx !== 0 && idx !== arr.length - 1;
  });
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function tryConsumeWhitespaceGrid(
  lines: string[],
  i: number,
): { table: DisplayTable; nextIndex: number } | null {
  const first = splitGridCells(lines[i] ?? '');
  if (!first || first.length < 3) return null;
  const rows = [first];
  let j = i + 1;
  while (j < lines.length) {
    const next = splitGridCells(lines[j] ?? '');
    if (!next || next.length !== first.length) break;
    rows.push(next);
    j += 1;
  }
  if (rows.length < 2 || !looksLikeDataTable(rows)) return null;
  return { table: { rows, headerRow: rowLooksLikeHeader(rows[0]) }, nextIndex: j };
}

function splitGridCells(line: string): string[] | null {
  const t = line.trim();
  if (!t || (isTableMarkupLine(t) && t.includes('\\begin'))) return null;
  if (/[?]$/.test(t)) return null;
  if (parseTallyHeader(t) || parseTallyDataRow(t)) return null;
  if (parsePictographRow(t) || parsePictographHeader(t)) return null;
  if (lineLooksLikeSentence(t)) return null;

  if (t.includes('\t')) {
    const cells = t.split('\t').map((c) => c.trim()).filter(Boolean);
    if (cells.length >= 3 && cellsLookCompact(cells)) return cells;
  }

  const pipe = parsePipeRow(t);
  if (pipe && pipe.length >= 3) return pipe;

  if (/\s{2,}/.test(t)) {
    const cells = t.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
    if (cells.length >= 3 && cellsLookCompact(cells)) return cells;
  }

  const cells = t.split(/\s+/);
  if (cells.length >= 3 && cellsLookCompact(cells) && !lineLooksLikeSentence(t)) return cells;
  return null;
}

function lineLooksLikeSentence(t: string): boolean {
  if (/[?:]$/.test(t)) return true;
  if (/[.!]$/.test(t) && t.split(/\s+/).length >= 6) return true;
  const stops = t
    .split(/\s+/)
    .filter((w) =>
      /^(the|of|and|in|is|to|for|had|which|given|below|number|students|that|with|from|this|was|were)$/i.test(
        w.replace(/[^A-Za-z]/g, ''),
      ),
    );
  return stops.length >= 2;
}

function cellsLookCompact(cells: string[]): boolean {
  if (cells.some((c) => c.length > 36)) return false;
  return cells.filter((c) => c.length > 20).length <= 1;
}

function looksLikeDataTable(rows: string[][]): boolean {
  const cols = rows[0]?.length ?? 0;
  if (rows.length < 2 || cols < 3) return false;
  const cells = rows.flat();
  const numeric = cells.filter((c) => /^[\d.,]+$/.test(c)).length;
  const classCodes = cells.filter((c) => new RegExp(String.raw`^${CLASS_CODE}$`, 'i').test(c)).length;
  if (classCodes >= 2 || numeric >= cols - 1) return true;
  const allProse = cells.every((c) => /^[A-Za-z][A-Za-z'-]*$/.test(c) && c.length >= 3);
  if (allProse) return false;
  return numeric > 0;
}

function rowLooksLikeHeader(row: string[]): boolean {
  return row.some((c) => !/^[\d.,]+$/.test(c));
}

function takeGroup(src: string, openIdx: number): { inner: string; end: number } | null {
  if (src[openIdx] !== '{') return null;
  let depth = 0;
  for (let i = openIdx; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return { inner: src.slice(openIdx + 1, i), end: i + 1 };
    }
  }
  return null;
}

function skipWs(src: string, i: number): number {
  while (i < src.length && /\s/.test(src[i] ?? '')) i += 1;
  return i;
}

function mergeAdjacentText(segments: DisplaySegment[]): DisplaySegment[] {
  const out: DisplaySegment[] = [];
  for (const seg of segments) {
    const last = out[out.length - 1];
    if (seg.type === 'text' && last?.type === 'text') {
      last.value += `\n${seg.value}`;
    } else {
      out.push(seg);
    }
  }
  return out;
}
