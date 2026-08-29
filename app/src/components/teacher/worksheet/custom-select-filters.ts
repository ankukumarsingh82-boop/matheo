export const ALL_CONCEPTS_VALUE = '';

export function nextCustomSelectOnClassChange<T>(
  nextClassLevel: string,
  currentClassLevel: string,
  current: { chapter: T | null; conceptCode: string },
): { classLevel: string; chapter: T | null; conceptCode: string } {
  if (nextClassLevel === currentClassLevel) {
    return {
      classLevel: currentClassLevel,
      chapter: current.chapter,
      conceptCode: current.conceptCode,
    };
  }
  return { classLevel: nextClassLevel, chapter: null, conceptCode: ALL_CONCEPTS_VALUE };
}

export function nextCustomSelectOnChapterChange<T>(chapter: T | null): {
  chapter: T | null;
  conceptCode: string;
} {
  return { chapter, conceptCode: ALL_CONCEPTS_VALUE };
}

export function customSelectTypeTabsEnabled(chapter: unknown | null): boolean {
  return Boolean(chapter);
}

export function customSelectConceptDisabled(chapter: unknown | null): boolean {
  return !chapter;
}

export function conceptOptionStillValid(
  conceptCode: string,
  items: Array<{ code: string }>,
): boolean {
  if (!conceptCode) return true;
  return items.some((item) => item.code === conceptCode);
}

export function chapterSelectLabel(option: {
  chapterNumber: number;
  title: string;
  partLabel?: string;
}): string {
  const part = option.partLabel ? ` · ${option.partLabel}` : '';
  return `${option.chapterNumber}. ${option.title}${part}`;
}
