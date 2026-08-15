/** Difficulty / Bloom weighted mastery step helpers (0–1 scale). */

export type QuestionDifficulty = 'easy' | 'medium' | 'hard';
export type BloomLevel =
  | 'remember'
  | 'understand'
  | 'apply'
  | 'analyze'
  | 'evaluate'
  | 'create';

const DIFFICULTY_WEIGHT: Record<QuestionDifficulty, number> = {
  easy: 0.6,
  medium: 1.0,
  hard: 1.4,
};

const BLOOM_WEIGHT: Record<BloomLevel, number> = {
  remember: 0.7,
  understand: 0.85,
  apply: 1.0,
  analyze: 1.15,
  evaluate: 1.2,
  create: 1.25,
};

export function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

export function normalizeDifficulty(raw: string | null | undefined): QuestionDifficulty {
  const v = (raw ?? 'medium').toLowerCase();
  if (v === 'easy' || v === 'hard') return v;
  return 'medium';
}

export function normalizeBloom(raw: string | null | undefined): BloomLevel {
  const v = (raw ?? 'apply').toLowerCase().replace(/\s+/g, '');
  if (v in BLOOM_WEIGHT) return v as BloomLevel;
  // Corrector / marker synonyms → canonical 6 buckets
  if (v.includes('applic')) return 'apply';
  if (v.includes('analy')) return 'analyze';
  if (v.includes('eval')) return 'evaluate';
  if (v.includes('creat')) return 'create';
  if (v.includes('under') || v.includes('compreh')) return 'understand';
  if (v.includes('remem') || v.includes('know') || v.includes('recall')) return 'remember';
  return 'apply';
}

/**
 * polarity: +1 support (success), -1 refute (failure)
 * base step 0.15 * |confidence| * difficulty * bloom
 */
export function masteryStep(input: {
  polarity: 1 | -1;
  confidence: number;
  difficulty?: string | null;
  bloomLevel?: string | null;
  base?: number;
}): number {
  const conf = clamp01(input.confidence);
  const d = DIFFICULTY_WEIGHT[normalizeDifficulty(input.difficulty)];
  const b = BLOOM_WEIGHT[normalizeBloom(input.bloomLevel)];
  const base = input.base ?? 0.15;
  return input.polarity * base * conf * d * b;
}

export function applyMasteryDelta(current: number, step: number): number {
  return clamp01(current + step);
}

export function misconceptionActivationStep(input: {
  polarity: 1 | -1;
  confidence: number;
}): number {
  // refute (error present) raises activation; support (clean success) lowers it
  const conf = clamp01(input.confidence);
  return input.polarity === -1 ? 0.25 * conf : -0.15 * conf;
}

export function strengthActivationStep(confidence: number): number {
  return 0.2 * clamp01(confidence);
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);
}

export function overlapScore(queryTokens: string[], doc: string): number {
  if (!queryTokens.length || !doc) return 0;
  const set = new Set(tokenize(doc));
  let hit = 0;
  for (const t of queryTokens) if (set.has(t)) hit++;
  return hit / queryTokens.length;
}
