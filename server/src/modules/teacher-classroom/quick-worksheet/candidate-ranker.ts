import type { KbQuestionRow } from '../../kb/kb.types';
import type { QuickDifficulty, QuickSectionQuestionType } from './types';

const DIFFICULTY_PROFILES: Record<QuickDifficulty, Record<string, number>> = {
  easy: { EASY: 70, MEDIUM: 30, HARD: 0 },
  medium: { EASY: 30, MEDIUM: 50, HARD: 20 },
  hard: { EASY: 10, MEDIUM: 40, HARD: 50 },
  mixed: { EASY: 30, MEDIUM: 50, HARD: 20 },
};

const BLOOM_ORDER = ['REMEMBER', 'UNDERSTAND', 'APPLY', 'ANALYZE', 'EVALUATE', 'CREATE'];

function isScienceOrPhysicsSubject(subject?: string | null): boolean {
  const value = subject?.trim().toLowerCase() ?? '';
  return value === 'science' || value === 'physics';
}

/** Class 9 Science/Physics banks have no HARD rows yet — treat HARD as MEDIUM. */
export function remapDifficultyBandForSubject(band: string, subject?: string | null): string {
  const normalized = band.trim().toUpperCase() || 'MEDIUM';
  if (normalized === 'HARD' && isScienceOrPhysicsSubject(subject)) return 'MEDIUM';
  return normalized;
}

export function difficultyBandsForProfile(difficulty: QuickDifficulty, subject?: string | null): string[] {
  const profile = DIFFICULTY_PROFILES[difficulty];
  const bands = Object.entries(profile)
    .filter(([, weight]) => weight > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([band]) => band);
  if (!isScienceOrPhysicsSubject(subject)) return bands;
  return [...new Set(bands.map((band) => remapDifficultyBandForSubject(band, subject)))];
}

export function pickTargetDifficulty(
  difficulty: QuickDifficulty,
  slotIndex: number,
  subject?: string | null,
): string {
  const profile = DIFFICULTY_PROFILES[difficulty];
  const entries = Object.entries(profile).filter(([, weight]) => weight > 0);
  const total = entries.reduce((sum, [, weight]) => weight + sum, 0);
  let cursor = slotIndex % total;
  let band = 'MEDIUM';
  for (const [nextBand, weight] of entries) {
    if (cursor < weight) {
      band = nextBand;
      break;
    }
    cursor -= weight;
  }
  return remapDifficultyBandForSubject(band, subject);
}

export function mapSectionTypeToKbType(sectionType: string): string {
  return kbQuestionTypesForSection(sectionType)[0] ?? 'short_answer';
}

/** KB type tags accepted for a Quick Generate section (primary first). */
export function kbQuestionTypesForSection(sectionType: string): string[] {
  switch (sectionType) {
    case 'mcq':
      return ['mcq'];
    case 'very_short':
    case 'short':
      return ['short_answer'];
    case 'long':
      return ['long_answer'];
    case 'case_study':
      return ['case_study', 'case_based', 'source_based', 'passage'];
    default:
      return ['short_answer'];
  }
}

/** Difficulty split agreed for Very Short vs Short. Other sections do not hard-filter difficulty. */
export function difficultyConstraintForSection(sectionType: string): {
  include: string[];
  allowNull: boolean;
} | null {
  switch (sectionType) {
    case 'very_short':
      return { include: ['EASY'], allowNull: false };
    case 'short':
      return { include: ['MEDIUM', 'HARD'], allowNull: true };
    default:
      return null;
  }
}

/** Used only after Short MEDIUM/HARD slots fail. */
export const SHORT_EASY_BLOOM_FALLBACK_CONSTRAINT: {
  include: string[];
  allowNull: boolean;
} = {
  include: ['EASY'],
  allowNull: false,
};

const SHORT_EASY_BLOOM_FALLBACK_ORDER = ['APPLY', 'UNDERSTAND', 'REMEMBER'];

export function shortEasyBloomRank(bloom: string | null | undefined): number {
  if (!bloom) return 99;
  const index = SHORT_EASY_BLOOM_FALLBACK_ORDER.indexOf(bloom.toUpperCase());
  return index === -1 ? 50 : index;
}

/** Prefer APPLY, then UNDERSTAND, then REMEMBER; quality/recent usage is a tie-break. */
export function rankShortEasyBloomFallback(
  candidates: KbQuestionRow[],
  recentUsageIds: Set<string>,
): KbQuestionRow[] {
  return [...candidates].sort((a, b) => {
    const bloomDiff = shortEasyBloomRank(a.bloomLevel) - shortEasyBloomRank(b.bloomLevel);
    if (bloomDiff !== 0) return bloomDiff;
    return candidateScore(b, 'EASY', recentUsageIds) - candidateScore(a, 'EASY', recentUsageIds);
  });
}

export function matchesDifficultyConstraint(
  difficulty: string | null | undefined,
  constraint: { include: string[]; allowNull: boolean } | null,
): boolean {
  if (!constraint) return true;
  const band = difficulty?.trim().toUpperCase();
  if (!band) return constraint.allowNull;
  return constraint.include.includes(band);
}

/** Marks/time are ranking-only for Quick Generate; do not drop rows that have NULL marks. */
export function marksFilterForSectionType(_sectionType: string): {
  marksMin?: number;
  marksMax?: number;
  maxTimeSec?: number;
  minTimeSec?: number;
} {
  return {};
}

export function rankCandidates(
  candidates: KbQuestionRow[],
  targetDifficulty: string,
  recentUsageIds: Set<string>,
): KbQuestionRow[] {
  return [...candidates].sort((a, b) => {
    const scoreA = candidateScore(a, targetDifficulty, recentUsageIds);
    const scoreB = candidateScore(b, targetDifficulty, recentUsageIds);
    return scoreB - scoreA;
  });
}

function candidateScore(
  candidate: Pick<KbQuestionRow, 'id' | 'qualityScore' | 'confidence' | 'difficulty'>,
  targetDifficulty: string,
  recentUsageIds: Set<string>,
): number {
  let score = (candidate.qualityScore ?? candidate.confidence ?? 0) * 100;
  if (candidate.difficulty?.toUpperCase() === targetDifficulty) score += 20;
  else if (candidate.difficulty) score += 5;
  if (recentUsageIds.has(candidate.id)) score -= 30;
  return score;
}

export function bloomSortValue(bloom: string | null | undefined): number {
  if (!bloom) return 99;
  const index = BLOOM_ORDER.indexOf(bloom.toUpperCase());
  return index === -1 ? 50 : index;
}

const CASE_STUDY_KB_TYPES = new Set(['case_study', 'case_based', 'source_based', 'passage']);

function hasUsableMcqOptions(options: unknown): boolean {
  if (options == null) return false;
  if (typeof options === 'string') {
    const trimmed = options.trim();
    return trimmed !== '' && trimmed !== 'null' && trimmed !== '[]' && trimmed !== '{}';
  }
  if (Array.isArray(options)) return options.length > 0;
  if (typeof options === 'object') return Object.keys(options as object).length > 0;
  return true;
}

/** Map a KB row onto Quick Generate section types (Very Short = EASY short_answer). */
export function classifyKbRowToSectionType(row: {
  questionType: string;
  difficulty?: string | null;
  options?: unknown;
}): QuickSectionQuestionType | null {
  const type = row.questionType.trim().toLowerCase();
  if (type === 'mcq') return hasUsableMcqOptions(row.options) ? 'mcq' : null;
  if (type === 'long_answer') return 'long';
  if (CASE_STUDY_KB_TYPES.has(type)) return 'case_study';
  if (type === 'short_answer') {
    const band = row.difficulty?.trim().toUpperCase() ?? '';
    if (band === 'EASY') return 'very_short';
    return 'short';
  }
  return null;
}

/** Catalog order: source priority, then Quick Generate medium score, then Bloom, then id. */
export type BrowseSourcePriority = {
  sortOrder: number;
  weight: number;
};

function sourcePriority(
  documentId: string | undefined,
  sourceByDocument?: Map<string, BrowseSourcePriority>,
): BrowseSourcePriority {
  if (!sourceByDocument) return { sortOrder: 0, weight: 0 };
  if (!documentId) return { sortOrder: Number.POSITIVE_INFINITY, weight: 0 };
  return sourceByDocument.get(documentId) ?? { sortOrder: Number.POSITIVE_INFINITY, weight: 0 };
}

export function browseSourcePriorityByDocument(
  selections: Array<{ documentId: string; sortOrder?: number; weight?: number }>,
): Map<string, BrowseSourcePriority> {
  const sourceByDocument = new Map<string, BrowseSourcePriority>();
  for (const selection of selections) {
    const next = {
      sortOrder: selection.sortOrder ?? 0,
      weight: selection.weight ?? 0,
    };
    const current = sourceByDocument.get(selection.documentId);
    if (
      !current ||
      next.sortOrder < current.sortOrder ||
      (next.sortOrder === current.sortOrder && next.weight > current.weight)
    ) {
      sourceByDocument.set(selection.documentId, next);
    }
  }
  return sourceByDocument;
}

export function rankBrowseCandidates<
  T extends Pick<KbQuestionRow, 'id' | 'qualityScore' | 'confidence' | 'difficulty' | 'bloomLevel'> & {
    documentId?: string;
  },
>(candidates: T[], usedIds: Set<string>, sourceByDocument?: Map<string, BrowseSourcePriority>): T[] {
  return [...candidates].sort((a, b) => {
    const aSrc = sourcePriority(a.documentId, sourceByDocument);
    const bSrc = sourcePriority(b.documentId, sourceByDocument);
    if (aSrc.sortOrder !== bSrc.sortOrder) return aSrc.sortOrder - bSrc.sortOrder;
    if (aSrc.weight !== bSrc.weight) return bSrc.weight - aSrc.weight;
    const scoreDiff = candidateScore(b, 'MEDIUM', usedIds) - candidateScore(a, 'MEDIUM', usedIds);
    if (scoreDiff !== 0) return scoreDiff;
    const bloomDiff = bloomSortValue(a.bloomLevel) - bloomSortValue(b.bloomLevel);
    if (bloomDiff !== 0) return bloomDiff;
    return a.id.localeCompare(b.id);
  });
}
