import type { StatusInput, StudentAnalyticsSummary, StudentStatus, TrendDirection } from '../teacher-analytics.types';

export function computeStatusScore(input: StatusInput): number {
  let score = 70;

  score -= Math.min(input.missingOrOverdueCount * 20, 40);

  if (input.assignmentAveragePct != null && input.assignmentAveragePct < 50) {
    score -= 25;
  }

  score -= Math.min(input.veryWeakConceptCount * 10, 30);

  if (input.trend === 'DECLINING') {
    score -= 15;
  }

  if (
    input.assignmentAveragePct != null &&
    input.assignmentAveragePct > 80 &&
    input.trend === 'IMPROVING'
  ) {
    score += 10;
  }

  return Math.max(0, Math.min(100, score));
}

export function scoreToStatus(score: number): StudentStatus {
  if (score < 40) return 'AT_RISK';
  if (score < 60) return 'NEEDS_SUPPORT';
  if (score < 80) return 'ON_TRACK';
  return 'EXCELLING';
}

export function buildStatusReason(input: StatusInput): string {
  const reasons: string[] = [];

  if (input.missingOrOverdueCount > 0) {
    reasons.push(
      input.missingOrOverdueCount === 1
        ? '1 missing or overdue assignment'
        : `${input.missingOrOverdueCount} missing or overdue assignments`,
    );
  }

  if (input.assignmentAveragePct != null && input.assignmentAveragePct < 50) {
    reasons.push(`assignment average ${Math.round(input.assignmentAveragePct)}%`);
  }

  if (input.veryWeakConceptCount > 0) {
    reasons.push(
      input.veryWeakConceptCount === 1
        ? '1 concept needs urgent attention'
        : `${input.veryWeakConceptCount} concepts need urgent attention`,
    );
  }

  if (input.trend === 'DECLINING') {
    reasons.push('performance declining this week');
  }

  if (reasons.length === 0) {
    if (input.assignmentAveragePct != null && input.assignmentAveragePct >= 80) {
      return 'Strong assignment performance and steady progress';
    }
    return 'On track with class expectations';
  }

  return reasons.slice(0, 2).join('; ');
}

export function buildStudentSummary(input: StatusInput & {
  assignmentAveragePct: number | null;
  practiceAccuracyPct: number | null;
  overallMasteryPct: number | null;
  trend: TrendDirection;
  lastActiveAt: Date | null;
  conceptsAtRisk: number;
  pendingSubmissions: number;
}): StudentAnalyticsSummary {
  const score = computeStatusScore(input);
  return {
    studentStatus: scoreToStatus(score),
    statusReason: buildStatusReason(input),
    assignmentAveragePct: input.assignmentAveragePct,
    practiceAccuracyPct: input.practiceAccuracyPct,
    overallMasteryPct: input.overallMasteryPct,
    trend: input.trend,
    lastActiveAt: input.lastActiveAt?.toISOString() ?? null,
    conceptsAtRisk: input.conceptsAtRisk,
    pendingSubmissions: input.pendingSubmissions,
  };
}

export function computeTrend(
  recentValues: number[],
  priorValues: number[],
): TrendDirection {
  if (recentValues.length === 0 && priorValues.length === 0) return 'STABLE';

  const recentAvg =
    recentValues.length > 0 ? recentValues.reduce((a, b) => a + b, 0) / recentValues.length : null;
  const priorAvg =
    priorValues.length > 0 ? priorValues.reduce((a, b) => a + b, 0) / priorValues.length : null;

  if (recentAvg == null || priorAvg == null) return 'STABLE';

  const delta = recentAvg - priorAvg;
  if (delta >= 5) return 'IMPROVING';
  if (delta <= -5) return 'DECLINING';
  return 'STABLE';
}

export function averagePct(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v != null);
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

export function scorePct(scored: number | null, max: number | null): number | null {
  if (scored == null || max == null || max <= 0) return null;
  return (scored / max) * 100;
}
