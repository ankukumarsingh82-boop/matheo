export type CaseStudyStemDisplay = {
  stem: string;
  hideBody: boolean;
};

function trimText(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Passage wins as the visible stem; body is used only when there is no passage. */
export function resolveCaseStudyStem(
  passage?: string | null,
  body?: string | null,
): CaseStudyStemDisplay {
  const trimmedPassage = trimText(passage);
  const trimmedBody = trimText(body);
  if (trimmedPassage) {
    return { stem: trimmedPassage, hideBody: true };
  }
  return { stem: trimmedBody, hideBody: false };
}
