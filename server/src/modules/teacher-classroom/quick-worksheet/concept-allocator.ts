import type { KbChapterQuestionStat } from '../../kb/kb.types';
import { chapterPoolKey } from './chapter-pool';
import type { PlannerSlot } from './types';

export function allocateConceptsToSlots(
  slots: PlannerSlot[],
  remainingStats: KbChapterQuestionStat[],
  questionType: string | string[],
  fallbackStats: KbChapterQuestionStat[] = remainingStats,
): PlannerSlot[] {
  const allowedTypes = new Set(
    (Array.isArray(questionType) ? questionType : [questionType]).filter(Boolean),
  );
  const slotsByPool = new Map<string, PlannerSlot[]>();
  for (const slot of slots) {
    const key = chapterPoolKey(slot);
    const list = slotsByPool.get(key) ?? [];
    list.push(slot);
    slotsByPool.set(key, list);
  }

  const updated: PlannerSlot[] = [];
  for (const chapterSlots of slotsByPool.values()) {
    const remaining = statsForSlots(chapterSlots, remainingStats, allowedTypes);
    const fallback = statsForSlots(chapterSlots, fallbackStats, allowedTypes);
    const remainingConcepts = buildConceptWeights(remaining);
    const fallbackConcepts = buildConceptWeights(fallback);
    const conceptQueue = buildRemainingThenFallbackQueue(
      remainingConcepts,
      fallbackConcepts,
      chapterSlots.length,
    );
    chapterSlots.forEach((slot, index) => {
      updated.push({
        ...slot,
        concept: conceptQueue[index] ?? remainingConcepts[0]?.concept ?? fallbackConcepts[0]?.concept ?? 'general',
      });
    });
  }

  return updated.sort((a, b) => a.slotIndex - b.slotIndex);
}

function statsForSlots(
  chapterSlots: PlannerSlot[],
  stats: KbChapterQuestionStat[],
  allowedTypes: Set<string>,
): KbChapterQuestionStat[] {
  return stats.filter(
    (stat) =>
      allowedTypes.has(stat.questionType) &&
      chapterSlots.some(
        (slot) => slot.documentId === stat.documentId && slot.chapterNumber === stat.chapterNumber,
      ),
  );
}

function buildConceptWeights(stats: KbChapterQuestionStat[]) {
  const weights = new Map<string, number>();
  for (const stat of stats) {
    if (!stat.concept || stat.count <= 0) continue;
    weights.set(stat.concept, (weights.get(stat.concept) ?? 0) + stat.count);
  }
  return [...weights.entries()].map(([concept, weight]) => ({ concept, weight }));
}

/**
 * Allocate slots proportional to remaining unused counts, never exceeding remaining.
 * Extra slots (after unused are exhausted, typically post-80%) use the full-bank mix.
 */
export function buildRemainingThenFallbackQueue(
  remaining: Array<{ concept: string; weight: number }>,
  fallback: Array<{ concept: string; weight: number }>,
  count: number,
): string[] {
  const remainingQueue = buildConceptQueue(
    remaining.map((item) => ({ ...item, cap: item.weight })),
    count,
  );
  if (remainingQueue.length >= count) return remainingQueue.slice(0, count);

  const leftover = count - remainingQueue.length;
  const fallbackQueue = buildConceptQueue(fallback, leftover);
  const queue = [...remainingQueue, ...fallbackQueue];
  while (queue.length < count) {
    queue.push(fallback[0]?.concept ?? remaining[0]?.concept ?? 'general');
  }
  return queue.slice(0, count);
}

function buildConceptQueue(
  concepts: Array<{ concept: string; weight: number; cap?: number }>,
  count: number,
) {
  const eligible = concepts.filter((item) => item.weight > 0);
  if (!eligible.length || count <= 0) return [];

  const total = eligible.reduce((sum, item) => sum + item.weight, 0);
  const quotas = eligible.map((item) => {
    const cap = item.cap ?? Number.POSITIVE_INFINITY;
    const quota = Math.min(Math.floor((count * item.weight) / total), cap);
    return { concept: item.concept, quota, cap };
  });
  let assigned = quotas.reduce((sum, item) => sum + item.quota, 0);
  let remainder = count - assigned;
  let index = 0;
  let guard = 0;
  while (remainder > 0 && guard < count * eligible.length + 8) {
    const hasRoom = quotas.some((item) => item.quota < item.cap);
    if (!hasRoom) break;
    const item = quotas[index % quotas.length];
    if (item.quota < item.cap) {
      item.quota += 1;
      remainder -= 1;
    }
    index += 1;
    guard += 1;
  }

  const queue: string[] = [];
  for (const item of quotas) {
    for (let i = 0; i < item.quota; i += 1) queue.push(item.concept);
  }
  return queue;
}
