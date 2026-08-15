import { useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import '../styles/math-text.css';
import { formatMathText, type MathTextMode } from '../lib/format-math-text';
import { tokenizeMathSegments } from '../lib/tokenize-math-segments';
import { splitDisplaySegments, isPlainTableCell, type DisplayTable } from '../lib/display-tables';
import { stripLatexDebris } from '../lib/worksheet/mcq-body-parser';
import { plainReportText } from '../reports/reportText';

/**
 * MathText — 문제 본문/개념/공식 텍스트에서 LaTeX 수식을 KaTeX 로 렌더링.
 * Data tables (markdown, tabular, class-section grids) render as HTML tables.
 */
export default function MathText({
  text,
  className,
  mode = 'llm-math',
}: {
  text: string;
  className?: string;
  mode?: MathTextMode;
}) {
  const { html, hasTable } = useMemo(() => renderMathDisplay(text ?? '', mode), [mode, text]);
  const Tag = hasTable ? 'div' : 'span';
  return (
    <Tag
      className={[className, hasTable ? 'math-text--block' : null].filter(Boolean).join(' ') || undefined}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function renderMathDisplay(text: string, mode: MathTextMode): { html: string; hasTable: boolean } {
  const segments = splitDisplaySegments(text);
  const hasTable = segments.some((seg) => seg.type === 'table');
  const html = segments
    .map((seg) => {
      if (seg.type === 'text') return renderInline(formatMathText(seg.value, mode));
      return renderTableHtml(seg.table, mode);
    })
    .join('');
  return { html, hasTable };
}

function renderTableHtml(table: DisplayTable, mode: MathTextMode): string {
  const body = table.rows
    .map((row, rowIndex) => {
      const tag = table.headerRow && rowIndex === 0 ? 'th' : 'td';
      const cells = row
        .map((cell) => {
          const html = isPlainTableCell(cell)
            ? escapeHtml(cell).replace(/\n/g, '<br/>')
            : renderInline(formatMathText(cell, mode));
          return `<${tag}>${html}</${tag}>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return `<div class="math-text-table-wrap"><table class="math-text-table">${body}</table></div>`;
}

function classify(tk: string): { tex: string; display: boolean } | null {
  if (tk.startsWith('$$') && tk.endsWith('$$') && tk.length >= 4) return { tex: tk.slice(2, -2), display: true };
  if (tk.startsWith('$') && tk.endsWith('$') && tk.length >= 2 && !tk.startsWith('$$')) return { tex: tk.slice(1, -1), display: false };
  if (tk.startsWith('\\[') && tk.endsWith('\\]') && tk.length >= 4) return { tex: tk.slice(2, -2), display: true };
  if (tk.startsWith('\\(') && tk.endsWith('\\)') && tk.length >= 4) return { tex: tk.slice(2, -2), display: false };
  return null;
}

function renderInline(src: string): string {
  const tokens = tokenizeMathSegments(src);
  const parts: string[] = [];
  for (const tk of tokens) {
    if (!tk) continue;
    const cls = classify(tk);
    if (cls) {
      parts.push(renderMathToken(cls.tex, cls.display, tk));
    } else {
      parts.push(escapeHtml(tk).replace(/\n/g, '<br/>'));
    }
  }
  return parts.join('');
}

function tryKatex(tex: string, display: boolean): string | null {
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: true,
      strict: 'ignore',
    });
  } catch {
    return null;
  }
}

function renderMathToken(tex: string, display: boolean, rawToken: string): string {
  const rendered = tryKatex(tex, display);
  if (rendered) return rendered;

  // Legacy rows still hold brace/delimiter debris (`} -x \le -7`). Repair once
  // and retry before giving up on real math rendering.
  const repaired = stripLatexDebris(tex);
  if (repaired && repaired !== tex) {
    const retried = tryKatex(repaired, display);
    if (retried) return retried;
  }

  return renderBrokenMath(tex, rawToken);
}

/**
 * Last resort: show symbols, not backslashes. Dropping to raw TeX turned a
 * broken option into `\le`/`\in` soup on screen; a Unicode rendering stays
 * readable and keeps the meaning of the expression.
 */
function renderBrokenMath(tex: string, rawToken: string): string {
  const source = stripMathDelimiters(rawToken).trim() || tex.trim();
  const readable = plainReportText(source) || source;
  return `<span class="math-text__fallback">${escapeHtml(readable).replace(/\n/g, '<br/>')}</span>`;
}

function stripMathDelimiters(value: string): string {
  if (value.startsWith('$$') && value.endsWith('$$')) return value.slice(2, -2);
  if (value.startsWith('$') && value.endsWith('$') && !value.startsWith('$$')) return value.slice(1, -1);
  if (value.startsWith('\\[') && value.endsWith('\\]')) return value.slice(2, -2);
  if (value.startsWith('\\(') && value.endsWith('\\)')) return value.slice(2, -2);
  return value;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
