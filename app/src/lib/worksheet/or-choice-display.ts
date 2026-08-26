/** Display model for an internal-choice (OR) question. */

export type OrChoiceBranch = {
  label: string;
  text: string;
  subParts?: string[];
};

export type OrChoiceDisplay = {
  stem?: string;
  branches: [OrChoiceBranch, OrChoiceBranch];
};

const OR_LINE_SPLIT_RE = /(?:^|\n)\s*OR\s*(?:\n|$)/;
const OR_INLINE_SPLIT_RE = /\s+OR\s+/;

function splitOrParts(body: string): string[] {
  const lineParts = body
    .split(OR_LINE_SPLIT_RE)
    .map((part) => part.trim())
    .filter(Boolean);
  if (lineParts.length === 2) return lineParts;
  const inlineParts = body
    .split(OR_INLINE_SPLIT_RE)
    .map((part) => part.trim())
    .filter(Boolean);
  if (inlineParts.length === 2) return inlineParts;
  return lineParts;
}

export function normalizeBranchLabel(label: string, index: number): string {
  const stripped = (label || '').replace(/^\(+/, '').replace(/\)+$/, '').trim();
  if (/^[A-Za-z]$/.test(stripped)) return stripped.toLowerCase();
  return stripped || (index === 0 ? 'a' : 'b');
}

export function stripLeadingBranchLabel(text: string, label: string): string {
  const escaped = normalizeBranchLabel(label, 0).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`^\\s*\\(?\\(?${escaped}\\)?\\)?[.):]?\\s*`, 'i'), '').trim();
}

function normalizeExtract(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function appendMissing(text: string, extras: string[] | undefined): string {
  let out = text.trim();
  const haystack = normalizeExtract(out);
  for (const extra of extras ?? []) {
    const piece = extra.trim();
    if (!piece) continue;
    if (haystack.includes(normalizeExtract(piece))) continue;
    out = out ? `${out}\n${piece}` : piece;
  }
  return out;
}

function leftoverAfter(body: string, bText: string): string {
  const lower = body.toLowerCase();
  const needle = bText.trim().toLowerCase();
  if (!needle) return '';
  const index = lower.lastIndexOf(needle);
  if (index < 0) return '';
  return body.slice(index + bText.trim().length).trim();
}

function formatBranch(
  branch: OrChoiceBranch,
  index: number,
  extras?: string[],
): OrChoiceBranch {
  const label = normalizeBranchLabel(branch.label, index);
  const text = appendMissing(stripLeadingBranchLabel(branch.text, label), extras);
  return { label, text, subParts: branch.subParts };
}

/**
 * Decide how to paint an OR question without dropping nested (i)/(ii) or a shared
 * stem, and without duplicating body+branches.
 *
 * - Prefer a `\nOR\n` split of `body` when it yields two parts (complete stored
 *   LaTeX, including teacher/AI edits).
 * - Otherwise keep structured branches, optionally with a short shared stem.
 * - If body no longer contains branch A and is longer than a stem, treat it as a
 *   full replacement and return undefined so the caller renders body as prose.
 */
export function buildOrChoiceDisplay(
  body: string | undefined,
  orBranches: OrChoiceBranch[] | undefined,
): OrChoiceDisplay | undefined {
  if (orBranches?.length !== 2) return undefined;
  const [rawA, rawB] = orBranches;
  const bodyTrim = (body ?? '').trim();
  const parts = splitOrParts(bodyTrim);

  if (parts.length === 2) {
    return {
      branches: [
        formatBranch({ ...rawA, text: parts[0] }, 0),
        formatBranch({ ...rawB, text: parts[1] }, 1, rawB.subParts),
      ],
    };
  }

  const aText = rawA.text.trim();
  const bText = rawB.text.trim();
  const bodyNorm = normalizeExtract(bodyTrim);
  const containsA = Boolean(aText) && bodyNorm.includes(normalizeExtract(aText));
  const containsB = Boolean(bText) && bodyNorm.includes(normalizeExtract(bText));
  const bothInBody = containsA && containsB;

  if (bodyTrim && !containsA) {
    const shorterThanBranches =
      bodyTrim.length < Math.max(aText.length, bText.length, 1);
    if (!shorterThanBranches) return undefined;
    return {
      stem: bodyTrim,
      branches: [
        formatBranch(rawA, 0, rawA.subParts),
        formatBranch(rawB, 1, rawB.subParts),
      ],
    };
  }

  const extrasB = bothInBody
    ? [leftoverAfter(bodyTrim, bText)].filter(Boolean)
    : rawB.subParts;

  return {
    branches: [
      formatBranch(rawA, 0, rawA.subParts),
      formatBranch(rawB, 1, extrasB),
    ],
  };
}
