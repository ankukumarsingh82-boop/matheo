export const ALL_CONCEPTS_VALUE = '';

/** Ontology concept filter is deferred until catalog mapping is ready to ship. */
export const CUSTOM_SELECT_CONCEPT_FILTER_ENABLED = false;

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
  items: Array<{ code: string; codes?: string[] }>,
): boolean {
  if (!conceptCode) return true;
  return items.some(
    (item) => item.code === conceptCode || Boolean(item.codes?.includes(conceptCode)),
  );
}

export function nextStoredConceptCode(
  conceptCode: string,
  items: Array<{ code: string; codes?: string[] }>,
): string {
  if (!conceptCode) return ALL_CONCEPTS_VALUE;
  const item = items.find(
    (option) => option.code === conceptCode || Boolean(option.codes?.includes(conceptCode)),
  );
  return item ? item.code : ALL_CONCEPTS_VALUE;
}

/** Keep Part I / Part II; hide board names like NCERT that clutter the chapter list. */
export function isUsefulChapterPartLabel(label?: string | null): boolean {
  const value = label?.trim() ?? '';
  if (!value) return false;
  if (/^ncert(?:\s+exemplar)?$/i.test(value)) return false;
  return true;
}

export function chapterSelectLabel(option: {
  chapterNumber: number;
  title: string;
  partLabel?: string;
}): string {
  const part = isUsefulChapterPartLabel(option.partLabel) ? ` · ${option.partLabel!.trim()}` : '';
  return `${option.chapterNumber}. ${option.title}${part}`;
}
