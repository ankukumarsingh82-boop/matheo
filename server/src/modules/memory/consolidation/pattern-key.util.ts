import { ConsolidationPatternType } from '@prisma/client';

/** Stable upsert key: type + sorted related ids. */
export function buildPatternKey(
  patternType: ConsolidationPatternType | string,
  relatedIds: string[],
): string {
  const sorted = [...new Set(relatedIds.map((id) => id.trim()).filter(Boolean))].sort();
  return `${patternType}:${sorted.join('|')}`;
}

export function mergeUniqueIds(...lists: Array<string[] | undefined>): string[] {
  const out = new Set<string>();
  for (const list of lists) {
    for (const id of list ?? []) {
      if (id) out.add(id);
    }
  }
  return [...out];
}

export function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}
