import type { KbChapterQuestionStat } from '../../kb/kb.types';
import type { PlannerSlot } from './types';

type ChapterSelection = {
  documentId: string;
  chapterNumber: number;
  canonicalChapterId?: string;
  sortOrder?: number;
};

function selectionKey(selection: ChapterSelection) {
  return `${selection.documentId}:${selection.chapterNumber}`;
}

export function allocateChaptersToSlots(
  slots: PlannerSlot[],
  selections: ChapterSelection[],
  stats: KbChapterQuestionStat[],
): PlannerSlot[] {
  if (!selections.length) return slots;
  const weights = new Map<string, number>();
  for (const selection of selections) {
    const key = selectionKey(selection);
    const chapterStats = stats.filter(
      (stat) =>
        stat.documentId === selection.documentId && stat.chapterNumber === selection.chapterNumber,
    );
    const weight = chapterStats.reduce((sum, stat) => sum + stat.count, 0);
    weights.set(key, Math.max(weight, 1));
  }
  const totalWeight = [...weights.values()].reduce((sum, value) => sum + value, 0);
  const quotas = new Map<string, number>();
  let assigned = 0;
  for (const selection of selections) {
    const key = selectionKey(selection);
    const quota = Math.floor((slots.length * (weights.get(key) ?? 1)) / totalWeight);
    quotas.set(key, quota);
    assigned += quota;
  }
  let remainder = slots.length - assigned;
  let chapterIndex = 0;
  while (remainder > 0) {
    const selection = selections[chapterIndex % selections.length];
    const key = selectionKey(selection);
    quotas.set(key, (quotas.get(key) ?? 0) + 1);
    remainder -= 1;
    chapterIndex += 1;
  }

  const chapterQueue: ChapterSelection[] = [];
  for (const selection of selections) {
    const count = quotas.get(selectionKey(selection)) ?? 0;
    for (let i = 0; i < count; i += 1) chapterQueue.push(selection);
  }

  return slots.map((slot, index) => {
    const selection = chapterQueue[index] ?? selections[0];
    return {
      ...slot,
      documentId: selection.documentId,
      chapterNumber: selection.chapterNumber,
      canonicalChapterId: selection.canonicalChapterId,
      sortOrder: selection.sortOrder,
    };
  });
}
