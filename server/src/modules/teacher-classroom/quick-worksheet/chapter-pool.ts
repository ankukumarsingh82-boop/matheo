export type ChapterPoolSelection = {
  documentId: string;
  chapterNumber: number;
  canonicalChapterId?: string;
  sortOrder?: number;
};

export function isPrimarySource(selection: { sortOrder?: number }): boolean {
  return (selection.sortOrder ?? 0) <= 0;
}

export function primarySelections<T extends { sortOrder?: number }>(selections: T[]): T[] {
  const primary = selections.filter(isPrimarySource);
  return primary.length ? primary : selections;
}

export function fallbackSelections<T extends { sortOrder?: number }>(selections: T[]): T[] {
  return selections.filter((selection) => !isPrimarySource(selection));
}

export function chapterPoolKey(selection: ChapterPoolSelection): string {
  const canonical = selection.canonicalChapterId?.trim();
  if (canonical) return canonical;
  return `${selection.documentId}:${selection.chapterNumber}`;
}

export function hardExcludePoolKey(poolKey: string, kbType: string): string {
  return `${poolKey}::${kbType}`;
}

export function groupSelectionsByPool<T extends ChapterPoolSelection>(
  selections: T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const selection of selections) {
    const key = chapterPoolKey(selection);
    const list = groups.get(key) ?? [];
    list.push(selection);
    groups.set(key, list);
  }
  return groups;
}
