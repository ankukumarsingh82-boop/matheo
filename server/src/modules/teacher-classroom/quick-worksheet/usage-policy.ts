/** Do not reuse a question for a teacher until this share of the type pool is used. */
export const TEACHER_USAGE_REUSE_THRESHOLD = 0.8;

/**
 * Per-teacher, per-type anti-repeat:
 * while usedInPool / poolSize < 80%, hard-exclude already-used IDs in that pool.
 * Once the teacher has used ≥80% of the pool, reuse is allowed.
 */
export function hardExcludeUsedIdsForPool(args: {
  poolIds: Iterable<string>;
  teacherUsedIds: Iterable<string>;
  threshold?: number;
}): Set<string> {
  const threshold = args.threshold ?? TEACHER_USAGE_REUSE_THRESHOLD;
  const pool = [...new Set([...args.poolIds].filter(Boolean))];
  if (!pool.length) return new Set();

  const used = new Set([...args.teacherUsedIds].filter(Boolean));
  const usedInPool = pool.filter((id) => used.has(id));
  const ratio = usedInPool.length / pool.length;
  if (ratio >= threshold) return new Set();
  return new Set(usedInPool);
}

export function buildHardExcludeByKbType(args: {
  poolIdsByKbType: Map<string, string[]>;
  teacherUsedIds: Iterable<string>;
  threshold?: number;
}): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  for (const [kbType, poolIds] of args.poolIdsByKbType) {
    result.set(
      kbType,
      hardExcludeUsedIdsForPool({
        poolIds,
        teacherUsedIds: args.teacherUsedIds,
        threshold: args.threshold,
      }),
    );
  }
  return result;
}
