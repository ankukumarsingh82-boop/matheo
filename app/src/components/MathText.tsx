import { useEffect, useMemo, useRef, type RefObject } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { formatMathText, type MathTextMode } from '../lib/format-math-text';

/**
 * MathText — 문제 본문/개념/공식 텍스트에서 LaTeX 수식을 KaTeX 로 렌더링.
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
  const html = useMemo(() => renderInline(formatMathText(text ?? '', mode)), [mode, text]);
  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

const MATH_RE = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\))/g;

function classify(tk: string): { tex: string; display: boolean } | null {
  if (tk.startsWith('$$') && tk.endsWith('$$') && tk.length >= 4) return { tex: tk.slice(2, -2), display: true };
  if (tk.startsWith('$') && tk.endsWith('$') && tk.length >= 2 && !tk.startsWith('$$')) return { tex: tk.slice(1, -1), display: false };
  if (tk.startsWith('\\[') && tk.endsWith('\\]') && tk.length >= 4) return { tex: tk.slice(2, -2), display: true };
  if (tk.startsWith('\\(') && tk.endsWith('\\)') && tk.length >= 4) return { tex: tk.slice(2, -2), display: false };
  return null;
}

function renderInline(src: string): string {
  const tokens = src.split(MATH_RE);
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

function renderMathToken(tex: string, display: boolean, rawToken: string): string {
  try {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: true,
      strict: 'ignore',
    });
  } catch {
    if (display) return renderBrokenDisplayMath(tex, rawToken);
    return escapeHtml(stripMathDelimiters(rawToken));
  }
}

function renderBrokenDisplayMath(tex: string, rawToken: string): string {
  const readable = stripMathDelimiters(rawToken).trim() || tex.trim();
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
