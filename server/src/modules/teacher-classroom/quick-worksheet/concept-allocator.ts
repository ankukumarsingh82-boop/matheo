import type { KbChapterQuestionStat, KbConceptBlueprint } from '../../kb/kb.types';
import type { PlannerSlot } from './types';

export function allocateConceptsToSlots(
  slots: PlannerSlot[],
  stats: KbChapterQuestionStat[],
  blueprints: KbConceptBlueprint[],
  questionType: string | string[],
): PlannerSlot[] {
  const allowedTypes = new Set(
    (Array.isArray(questionType) ? questionType : [questionType]).filter(Boolean),
  );
  const slotsByChapter = new Map<string, PlannerSlot[]>();
  for (const slot of slots) {
    const key = `${slot.documentId}:${slot.chapterNumber}`;
    const list = slotsByChapter.get(key) ?? [];
    list.push(slot);
    slotsByChapter.set(key, list);
  }

  const updated: PlannerSlot[] = [];
  for (const [chapterKey, chapterSlots] of slotsByChapter) {
    const [documentId, chapterNumber] = chapterKey.split(':');
    const chapterStats = stats.filter(
      (stat) =>
        stat.documentId === documentId &&
        stat.chapterNumber === Number(chapterNumber) &&
        allowedTypes.has(stat.questionType),
    );
    const concepts = buildConceptWeights(chapterStats, blueprints);
    const conceptQueue = buildConceptQueue(concepts, chapterSlots.length);
    chapterSlots.forEach((slot, index) => {
      updated.push({
        ...slot,
        concept: conceptQueue[index] ?? concepts[0]?.concept ?? 'general',
      });
    });
  }

  return updated.sort((a, b) => a.slotIndex - b.slotIndex);
}

function buildConceptWeights(
  stats: KbChapterQuestionStat[],
  blueprints: KbConceptBlueprint[],
) {
  const weights = new Map<string, number>();
  for (const stat of stats) {
    weights.set(stat.concept, (weights.get(stat.concept) ?? 0) + stat.count);
  }
  for (const blueprint of blueprints) {
    weights.set(blueprint.concept, (weights.get(blueprint.concept) ?? 0) + blueprint.weight * 10);
  }
  if (!weights.size) {
    return [{ concept: 'general', weight: 1 }];
  }
  return [...weights.entries()].map(([concept, weight]) => ({ concept, weight }));
}

function buildConceptQueue(concepts: Array<{ concept: string; weight: number }>, count: number) {
  const total = concepts.reduce((sum, item) => sum + item.weight, 0);
  const queue: string[] = [];
  let assigned = 0;
  const quotas = concepts.map((item) => ({
    concept: item.concept,
    quota: Math.floor((count * item.weight) / total),
  }));
  assigned = quotas.reduce((sum, item) => sum + item.quota, 0);
  let remainder = count - assigned;
  let index = 0;
  while (remainder > 0) {
    quotas[index % quotas.length].quota += 1;
    remainder -= 1;
    index += 1;
  }
  for (const item of quotas) {
    for (let i = 0; i < item.quota; i += 1) queue.push(item.concept);
  }
  while (queue.length < count) {
    queue.push(concepts[0]?.concept ?? 'general');
  }
  return queue;
}
