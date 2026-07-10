import type { GradingSummary } from '../assignment-grading/grading-summary.builder';
import {
  FOOTER_QUOTE,
  REMEMBER_QUOTE,
  growthMessage,
  understandingSubtext,
  validateNextOpportunity,
  validateStrength,
} from './learning-reflection.copy';

export type UnderstandingLevel = 'strong' | 'developing' | 'building';
export type GrowthKind = 'first' | 'improving' | 'declining' | 'stable';

export type LearningReflectionGrowth = {
  kind: GrowthKind;
  previousScore: number | null;
  previousMaxMarks: number | null;
  previousAssignmentTitle: string | null;
  message: string;
};

export type LearningReflectionPayload = {
  assignmentTitle: string;
  topic: string;
  scoreEarned: number;
  scorePossible: number;
  scorePercent: number;
  understandingLevel: UnderstandingLevel;
  understandingLabel: string;
  understandingSubtext: string;
  strength: string;
  nextOpportunity: string;
  growth: LearningReflectionGrowth;
  rememberQuote: string;
  footerQuote: string;
  releasedToStudentAt: string | null;
};

export type PriorSubmissionSnapshot = {
  marksScored: number | null;
  maxMarks: number | null;
  assignmentTitle: string;
};

function normalizeTopic(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

export function resolveTopic(input: {
  chapterLabel?: string | null;
  currentTopic?: string | null;
  assignmentTitle: string;
}): string {
  return input.chapterLabel?.trim()
    || input.currentTopic?.trim()
    || input.assignmentTitle.trim();
}

export function deriveUnderstandingLevel(scorePercent: number): UnderstandingLevel {
  if (scorePercent >= 75) return 'strong';
  if (scorePercent >= 50) return 'developing';
  return 'building';
}

export function understandingLabel(level: UnderstandingLevel): string {
  switch (level) {
    case 'strong':
      return 'Strong';
    case 'developing':
      return 'Developing';
    case 'building':
      return 'Building foundations';
    default:
      return 'Developing';
  }
}

export function computeGrowthTrend(
  currentScore: number,
  currentMax: number,
  prior: PriorSubmissionSnapshot | null,
): LearningReflectionGrowth {
  if (!prior || prior.marksScored == null) {
    return {
      kind: 'first',
      previousScore: null,
      previousMaxMarks: null,
      previousAssignmentTitle: null,
      message: growthMessage('first'),
    };
  }

  const priorScore = prior.marksScored;
  const priorMax = prior.maxMarks ?? currentMax;
  const currentPercent = currentMax > 0 ? (currentScore / currentMax) * 100 : 0;
  const priorPercent = priorMax > 0 ? (priorScore / priorMax) * 100 : 0;
  const percentDelta = currentPercent - priorPercent;
  const markDelta = currentScore - priorScore;

  let kind: GrowthKind = 'stable';
  if (markDelta >= 1 || percentDelta >= 5) {
    kind = 'improving';
  } else if (markDelta <= -1 || percentDelta <= -5) {
    kind = 'declining';
  }

  return {
    kind,
    previousScore: priorScore,
    previousMaxMarks: priorMax,
    previousAssignmentTitle: prior.assignmentTitle,
    message: growthMessage(kind),
  };
}

export function topicsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeTopic(a);
  const right = normalizeTopic(b);
  if (!left || !right) return false;
  return left === right;
}

export function buildLearningReflection(input: {
  assignmentTitle: string;
  topic: string;
  scoreEarned: number;
  scorePossible: number;
  gradingSummary: GradingSummary | null;
  studentStrengthFallback?: string | null;
  priorSubmission: PriorSubmissionSnapshot | null;
  releasedToStudentAt: Date | null;
}): LearningReflectionPayload {
  const scorePossible = input.scorePossible > 0 ? input.scorePossible : 1;
  const scorePercent = Math.round((input.scoreEarned / scorePossible) * 100);
  const understandingLevel = deriveUnderstandingLevel(scorePercent);

  const rawStrength = input.gradingSummary?.strength
    ?? input.studentStrengthFallback
    ?? null;
  const rawNext = input.gradingSummary?.nextStep
    ?? input.gradingSummary?.priorityGap
    ?? null;

  const growth = computeGrowthTrend(input.scoreEarned, scorePossible, input.priorSubmission);
  const nextOpportunity = validateNextOpportunity(rawNext, input.gradingSummary?.priorityGap);

  return {
    assignmentTitle: input.assignmentTitle,
    topic: input.topic,
    scoreEarned: input.scoreEarned,
    scorePossible,
    scorePercent,
    understandingLevel,
    understandingLabel: understandingLabel(understandingLevel),
    understandingSubtext: understandingSubtext(understandingLevel),
    strength: validateStrength(rawStrength),
    nextOpportunity,
    growth,
    rememberQuote: REMEMBER_QUOTE,
    footerQuote: FOOTER_QUOTE,
    releasedToStudentAt: input.releasedToStudentAt?.toISOString() ?? null,
  };
}
