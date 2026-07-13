import { useEffect, useRef, type RefObject } from 'react';
import renderMathInElement from 'katex/contrib/auto-render';
import 'katex/dist/katex.min.css';
import { prepareMathText } from '../lib/amit-math-text';
import { validateAndRepairPreparedText } from '../lib/amit-math-validation';
import { plainReportText } from '../reports/reportText';

type CorrectorMathMode = 'inline' | 'block' | 'auto' | 'raw';

const RENDER_OPTIONS = {
  delimiters: [
    { left: '$$', right: '$$', display: true },
    { left: '\\[', right: '\\]', display: true },
    { left: '\\(', right: '\\)', display: false },
    { left: '$', right: '$', display: false },
  ],
  throwOnError: false,
  errorColor: '#b91c1c',
};

function useCorrectorMathRender(
  text: string,
  mode: CorrectorMathMode,
  containerRef: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const prepared = validateAndRepairPreparedText(prepareMathText(text, mode));
    el.replaceChildren();
    el.textContent = prepared;
    renderMathInElement(el, RENDER_OPTIONS);
    el.querySelectorAll('.katex-error').forEach((node) => {
      const raw = node.textContent ?? '';
      const fallback = document.createElement('span');
      fallback.className = 'math-text__fallback';
      fallback.textContent = plainReportText(raw) || raw;
      node.replaceWith(fallback);
    });
  }, [text, mode, containerRef]);
}

/** AmitSirWork-style KaTeX auto-render for corrector grading reports. */
export default function CorrectorMathText({
  text,
  mode = 'auto',
  className,
}: {
  text: string;
  mode?: CorrectorMathMode;
  className?: string;
}) {
  const divRef = useRef<HTMLDivElement>(null);
  const spanRef = useRef<HTMLSpanElement>(null);
  const inline = mode === 'inline';

  useCorrectorMathRender(text, mode, inline ? spanRef : divRef);

  if (!text?.trim()) return null;

  const classNames = [className ?? 'math-content', inline ? 'math-inline' : ''].filter(Boolean).join(' ');

  if (inline) {
    return <span ref={spanRef} className={classNames} />;
  }

  return <div ref={divRef} className={classNames} />;
}
