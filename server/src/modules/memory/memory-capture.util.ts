import { ErrorCode } from '@prisma/client';
import { MEMORY_SCHEMA_VERSIONS } from '../../common/constants/memory-schema.constants';
import { versionedMetadata } from './memory-payload.util';

export function inferHomeworkErrorCodes(
  conceptualWeaknesses?: Array<{ severity?: string }>,
): ErrorCode[] {
  if (!conceptualWeaknesses?.length) return [];
  const severities = conceptualWeaknesses.map((w) => w.severity ?? 'moderate');
  if (severities.includes('major')) return [ErrorCode.CON];
  if (severities.includes('moderate')) return [ErrorCode.LOGIC];
  return [ErrorCode.CALC];
}

export function homeworkEvidenceSignal(performanceRatio: number): string {
  if (performanceRatio >= 0.85) return 'supports_mastery';
  if (performanceRatio <= 0.15) return 'supports_weakness';
  return 'neutral';
}

export function attemptEvidenceSignal(isCorrect: boolean, performanceRatio?: number): string {
  const ratio = typeof performanceRatio === 'number' ? performanceRatio : isCorrect ? 1 : 0;
  if (ratio >= 0.85) return 'supports_mastery';
  if (ratio <= 0.15) return 'supports_weakness';
  return 'neutral';
}

export function buildAttemptEvidenceSummary(input: {
  isCorrect: boolean;
  performanceRatio?: number;
  context: string;
}): string {
  const ratio = typeof input.performanceRatio === 'number' ? input.performanceRatio : input.isCorrect ? 1 : 0;
  const pct = Math.round(ratio * 100);
  return `${input.context} attempt scored ${pct}% — ${ratio >= 0.85 ? 'supports mastery' : ratio <= 0.15 ? 'supports weakness' : 'neutral signal'}.`;
}

export function wrapHomeworkMarking<T extends Record<string, unknown>>(marking: T) {
  return versionedMetadata('homeworkMarking', marking);
}

/** Prefer for new homework writes — full evidence@2 envelope. */
export { wrapHomeworkEvidenceEnvelope } from './homework-evidence.mapper';

export function wrapAnswerCopyMetadata<T extends Record<string, unknown>>(data: T) {
  return versionedMetadata('studentAnswerCopyMetadata', data);
}

export const ATTEMPT_OBSERVATION_SCHEMA = MEMORY_SCHEMA_VERSIONS.attemptObservation;
