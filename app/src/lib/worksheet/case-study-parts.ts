export type CaseStudySubPart = {
  body: string;
  questionNumber?: string;
  marks?: number;
};

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv'];

/** Prefer 3–5 parts for one CBSE-style case study on a worksheet. */
export const CASE_STUDY_MAX_SUBPARTS = 5;

function subPartIndexLabel(index: number): string {
  return ROMAN[index] ?? String(index + 1);
}

/** Unwrap `\text{plain}` / `$...$` wrappers into readable stem text. */
export function normalizeCaseStudyBody(raw: string): string {
  let text = raw.trim();
  if (!text) return '';

  // Prefer plain text when latexBody is only a \text{...} wrapper.
  const textOnly = text.match(/^\\text\{([\s\S]*)\}$/);
  if (textOnly) {
    text = textOnly[1].replace(/\\([{}$])/g, '$1').trim();
  }

  // Strip outer math delimiters around plain phrases.
  if (/^\$[^$]+\$$/.test(text)) {
    text = text.slice(1, -1).trim();
    const innerText = text.match(/^\\text\{([\s\S]*)\}$/);
    if (innerText) text = innerText[1].trim();
  }

  return text.replace(/\\([{}$])/g, '$1').trim();
}

/** `5(i)` / `Q5(ii)` / `(iii)` → `(i)` style labels. */
export function normalizeCaseStudyLabel(raw: string | undefined, index: number): string {
  if (!raw?.trim()) return `(${subPartIndexLabel(index)})`;
  const match = raw.trim().match(/\(?([ivxlcdm]+)\)?$/i);
  if (match) return `(${match[1].toLowerCase()})`;
  return `(${subPartIndexLabel(index)})`;
}

export function parseCaseStudySubQuestions(
  raw: unknown,
  options?: { maxParts?: number },
): CaseStudySubPart[] {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const subParts = (raw as Record<string, unknown>).subParts;
    if (Array.isArray(subParts)) raw = subParts;
  }
  if (!Array.isArray(raw)) return [];

  const maxParts = options?.maxParts ?? Number.POSITIVE_INFINITY;
  const parts: CaseStudySubPart[] = [];

  for (const [index, item] of raw.entries()) {
    if (parts.length >= maxParts) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;

    // Prefer plain `body` over latexBody when latexBody is a \text{...} wrapper.
    const plainBody = typeof obj.body === 'string' ? obj.body.trim() : '';
    const latexBody = typeof obj.latexBody === 'string' ? obj.latexBody.trim() : '';
    const preferred =
      plainBody ||
      (latexBody.startsWith('\\text{') ? plainBody || latexBody : latexBody) ||
      latexBody;
    const body = normalizeCaseStudyBody(preferred);
    if (!body) continue;

    const questionNumber = normalizeCaseStudyLabel(
      typeof obj.questionNumber === 'string' ? obj.questionNumber : undefined,
      parts.length,
    );
    const marks = typeof obj.marks === 'number' && Number.isFinite(obj.marks) ? obj.marks : undefined;

    parts.push({ body, questionNumber, marks });
  }

  return parts;
}

export function hasCaseStudySubQuestions(raw: unknown): boolean {
  return parseCaseStudySubQuestions(raw).length > 0;
}
