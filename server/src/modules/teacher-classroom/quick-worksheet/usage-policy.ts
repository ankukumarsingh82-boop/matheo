/** Do not reuse a question for a class until this share of the chapter+type pool is used. */
export const CLASS_USAGE_REUSE_THRESHOLD = 0.8;

/**
 * Per-class, per-chapter, per-type anti-repeat:
 * while usedInPool / poolSize < 80%, hard-exclude already-used IDs in that pool.
 * Once the class has used ≥80% of the pool, reuse is allowed.
 */
export function hardExcludeUsedIdsForPool(args: {
  poolIds: Iterable<string>;
  usedIds: Iterable<string>;
  threshold?: number;
}): Set<string> {
  const threshold = args.threshold ?? CLASS_USAGE_REUSE_THRESHOLD;
  const pool = [...new Set([...args.poolIds].filter(Boolean))];
  if (!pool.length) return new Set();

  const used = new Set([...args.usedIds].filter(Boolean));
  const usedInPool = pool.filter((id) => used.has(id));
  const ratio = usedInPool.length / pool.length;
  if (ratio >= threshold) return new Set();
  return new Set(usedInPool);
}

export function buildHardExcludeByChapterAndKbType(args: {
  poolIdsByChapterAndKbType: Map<string, string[]>;
  usedIds: Iterable<string>;
  threshold?: number;
}): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  for (const [key, poolIds] of args.poolIdsByChapterAndKbType) {
    result.set(
      key,
      hardExcludeUsedIdsForPool({
        poolIds,
        usedIds: args.usedIds,
        threshold: args.threshold,
      }),
    );
  }
  return result;
}

export function newClassQuestionUsageRows(args: {
  teacherId: string;
  classId: string;
  questionIds: Array<string | null | undefined>;
  alreadyUsed: Iterable<string>;
}): Array<{ teacherId: string; classId: string; questionId: string }> {
  const seen = new Set([...args.alreadyUsed].filter(Boolean));
  const rows: Array<{ teacherId: string; classId: string; questionId: string }> = [];
  for (const questionId of args.questionIds) {
    const id = questionId?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    rows.push({ teacherId: args.teacherId, classId: args.classId, questionId: id });
  }
  return rows;
}
