import type { OntologyPool } from './ontology-catalog.service';
import { overlapScore, tokenize } from './ontology-mastery.math';

export type MiscHit = { misconceptionId: string; weight: number };

export type ReconcileExactMisconceptionsInput = {
  misconceptions: MiscHit[];
  misconceptionExact: boolean | undefined;
  errorCodes: string[];
  pool: OntologyPool;
  /** True when the student attempt shows errors (codes or refute performance). */
  studentErred: boolean;
};

export type ReconcileExactMisconceptionsResult = {
  misconceptions: MiscHit[];
  miscUnknown: boolean;
  rejectedIds: string[];
  reasonCode?: string;
};

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/** True if misconception is an exact family match for one of the SEO/corrector error codes. */
export function misconceptionMatchesErrorCodes(
  m: OntologyPool['misconceptions'][number],
  errorCodes: string[],
): boolean {
  if (!errorCodes.length) return true;
  const codes = errorCodes.map(normalizeCode);
  const mapped = normalizeCode(m.mapsToErrorCode ?? '');
  if (mapped && codes.includes(mapped)) return true;
  const miscCode = normalizeCode(m.misconceptionCode);
  if (codes.some((c) => miscCode === c || miscCode.includes(c))) return true;
  const aliases = (m.aliases ?? '').toUpperCase();
  if (codes.some((c) => aliases.split('|').some((a) => a.trim() === c || a.includes(c)))) {
    return true;
  }
  return false;
}

export function pinErrorAlignedMisconceptions(
  pool: OntologyPool,
  errorCodes: string[],
  limit = 40,
  /** SEO/marking/student text — ranks skill-linked candidates for visibility only. */
  queryText?: string,
): OntologyPool['misconceptions'] {
  if (!errorCodes.length) return pool.misconceptions.slice(0, limit);
  // Prefer skill-linked error-family miscs so large CON/ALG catalogs do not
  // bury chapter-relevant buckets (e.g. newly observed C12 parametric slips).
  const skillLinked = new Set(pool.skillMisc.map((sm) => sm.misconceptionId));
  const alignedSkill: OntologyPool['misconceptions'] = [];
  const alignedOther: OntologyPool['misconceptions'] = [];
  const rest: OntologyPool['misconceptions'] = [];
  for (const m of pool.misconceptions) {
    if (misconceptionMatchesErrorCodes(m, errorCodes)) {
      if (skillLinked.has(m.misconceptionId)) alignedSkill.push(m);
      else alignedOther.push(m);
    } else {
      rest.push(m);
    }
  }
  if (queryText?.trim()) {
    const q = tokenize(queryText);
    const rank = (m: OntologyPool['misconceptions'][number]) =>
      overlapScore(
        q,
        `${m.label} ${m.description ?? ''} ${m.embeddingText ?? ''} ${m.aliases ?? ''}`,
      );
    alignedSkill.sort((a, b) => rank(b) - rank(a));
    alignedOther.sort((a, b) => rank(b) - rank(a));
  }
  return [...alignedSkill, ...alignedOther, ...rest].slice(0, limit);
}

/**
 * Exact-only misconception gate: no closest-match replacement.
 * Keep LLM misc IDs only when misconceptionExact and error-code gate pass.
 */
export function reconcileExactMisconceptions(
  input: ReconcileExactMisconceptionsInput,
): ReconcileExactMisconceptionsResult {
  const byId = new Map(input.pool.misconceptions.map((m) => [m.misconceptionId, m]));
  const rejectedIds: string[] = [];
  let kept = input.misconceptions.filter((hit) => byId.has(hit.misconceptionId));

  if (input.misconceptionExact !== true) {
    rejectedIds.push(...kept.map((m) => m.misconceptionId));
    kept = [];
  } else if (input.errorCodes.length) {
    const next: MiscHit[] = [];
    for (const hit of kept) {
      const row = byId.get(hit.misconceptionId);
      if (row && misconceptionMatchesErrorCodes(row, input.errorCodes)) next.push(hit);
      else rejectedIds.push(hit.misconceptionId);
    }
    kept = next;
  }

  const miscUnknown = kept.length === 0 && input.studentErred;
  return {
    misconceptions: kept.slice(0, 2),
    miscUnknown,
    rejectedIds: [...new Set(rejectedIds)],
    reasonCode: miscUnknown ? 'UNKNOWN_MISC_NO_EXACT_MATCH' : undefined,
  };
}

/** Heuristic: only exact code/alias hits — never token-overlap closest match. */
export function heuristicExactMisconceptions(
  pool: OntologyPool,
  errorCodes: string[],
): MiscHit[] {
  if (!errorCodes.length) return [];
  const hits: MiscHit[] = [];
  const seen = new Set<string>();
  for (const code of errorCodes) {
    for (const m of pool.misconceptions) {
      if (!misconceptionMatchesErrorCodes(m, [code])) continue;
      if (seen.has(m.misconceptionId)) continue;
      seen.add(m.misconceptionId);
      hits.push({ misconceptionId: m.misconceptionId, weight: 1 });
      if (hits.length >= 2) return hits;
    }
  }
  return hits;
}
