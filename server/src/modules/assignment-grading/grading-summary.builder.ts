import type { QuestionSolution } from './grading-setup.mapper';

export type ConceptualWeakness = {
  area: string;
  description: string;
  severity: 'minor' | 'moderate' | 'major';
  evidence?: string;
  remediation?: string;
};

export type MarkingStepResult = {
  stepId: string;
  order: number;
  criterion: string;
  maxMarks: number;
  awardedMarks: number;
  status: 'AWARDED' | 'PARTIAL' | 'DEDUCTED' | 'NOT_ATTEMPTED';
  evidenceQuote?: string;
  reason?: string;
  isSatisfied?: boolean;
};

export type PerQuestionMarking = {
  questionNumber: string;
  awardedMarks: number | null;
  maxMarks: number;
  prompt?: string;
  /** Image sources for student UI to render (not shown as text). */
  diagramImageUrls?: string[];
  studentWork?: string | null;
  extractedAnswer?: string | null;
  markingRationale?: string;
  overallFeedback?: string;
  strengths?: string[];
  conceptualWeaknesses?: ConceptualWeakness[];
  improvementFocus?: string;
  modelSolution?: QuestionSolution | null;
  confidence?: number | null;
  needsReview?: boolean;
  stepResults?: MarkingStepResult[];
  satisfiedSteps?: string[];
  missingSteps?: string[];
};

export type GradingSummary = {
  studentName: string;
  assignmentTitle: string;
  scoreEarned: number;
  scorePossible: number;
  scorePercent: number;
  letterBand: string;
  submittedAt: string | null;
  gradedAt: string;
  verdict: string;
  attempt: {
    attempted: number;
    totalQuestions: number;
    fullCount: number;
    partialCount: number;
    zeroCount: number;
    blankCount: number;
  };
  strength: string;
  priorityGap: string;
  weakConcepts: Array<{ area: string; severity: string }>;
  lostMarks: Array<{ questionNumber: string; awarded: number; max: number; reason: string }>;
  nextStep: string;
  flags: string[];
  reviewStatus: 'PENDING' | 'APPROVED';
  autoRelease: boolean;
  /** True when one or more graded questions lack a model solution snapshot. */
  solutionsIncomplete?: boolean;
};

export type StudentGradingReport = {
  scoreEarned: number;
  scorePossible: number;
  scorePercent: number;
  letterBand: string;
  verdict: string;
  improvementFocus: string;
  solutionsIncomplete?: boolean;
  items: Array<{
    questionNumber: string;
    awardedMarks: number | null;
    maxMarks: number;
    feedback: string;
    prompt?: string;
    /** Image sources for student UI to render (not shown as text). */
    diagramImageUrls?: string[];
    extractedAnswer?: string | null;
    studentWork?: string | null;
    /** WorksheetQuestion.kind when available (e.g. MCQ). */
    kind?: string | null;
    /** Worksheet metadata.questionType when available (e.g. mcq). */
    questionType?: string | null;
    markingRationale?: string;
    strengths?: string[];
    conceptualWeaknesses?: ConceptualWeakness[];
    confidence?: number | null;
    improvementFocus?: string;
    modelSolution?: QuestionSolution | null;
    stepResults?: MarkingStepResult[];
    satisfiedSteps?: string[];
    missingSteps?: string[];
  }>;
};

/** Numeric-aware order so "2" comes before "10" (Postgres string ASC does not). */
export function compareQuestionNumbers(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Worksheet position first (paper order), then natural questionNumber.
 * Null positions sort after positioned rows.
 */
export function compareGradeDisplayOrder(
  a: { questionNumber: string; position?: number | null },
  b: { questionNumber: string; position?: number | null },
): number {
  const pa = a.position;
  const pb = b.position;
  if (pa != null && pb != null && pa !== pb) return pa - pb;
  if (pa != null && pb == null) return -1;
  if (pa == null && pb != null) return 1;
  return compareQuestionNumbers(a.questionNumber, b.questionNumber);
}

export function buildRichStudentReportFromGrades(
  summary: StudentGradingReport | null,
  grades: Array<{
    questionNumber: string;
    prompt: string;
    maxMarks: number;
    awardedMarks: number | null;
    extractedAnswer: string | null;
    studentWork: string | null;
    confidence: number | null;
    marking: unknown;
    /** WorksheetQuestion.position when available — preferred sort key. */
    position?: number | null;
    /** WorksheetQuestion.kind when available (e.g. MCQ). */
    kind?: string | null;
    /** Worksheet metadata.questionType when available (e.g. mcq). */
    questionType?: string | null;
    /** Live diagram image sources from worksheet metadata when available. */
    diagramImageUrls?: string[];
  }>,
): StudentGradingReport | null {
  if (!grades.length && !summary) return summary;

  const summaryByNumber = new Map(
    (summary?.items ?? []).map((item) => [item.questionNumber, item]),
  );

  const items = (
    grades.length
      ? grades.map((grade) => {
          const marking = (grade.marking ?? {}) as {
            overallFeedback?: string;
            markingRationale?: string;
            strengths?: string[];
            conceptualWeaknesses?: ConceptualWeakness[];
            improvementFocus?: string;
            modelSolution?: QuestionSolution | null;
            stepResults?: MarkingStepResult[];
            satisfiedSteps?: string[];
            missingSteps?: string[];
          };
          const summaryItem = summaryByNumber.get(grade.questionNumber);
          const modelSolution = marking.modelSolution ?? summaryItem?.modelSolution ?? null;
          const diagramImageUrls =
            grade.diagramImageUrls?.length
              ? grade.diagramImageUrls
              : summaryItem?.diagramImageUrls;
          return {
            questionNumber: grade.questionNumber,
            awardedMarks: grade.awardedMarks,
            maxMarks: grade.maxMarks,
            feedback: marking.overallFeedback || marking.markingRationale || '',
            prompt: grade.prompt,
            ...(diagramImageUrls?.length ? { diagramImageUrls } : {}),
            extractedAnswer: grade.extractedAnswer,
            studentWork: grade.studentWork,
            kind: grade.kind ?? summaryItem?.kind ?? null,
            questionType: grade.questionType ?? summaryItem?.questionType ?? null,
            markingRationale: marking.markingRationale,
            strengths: marking.strengths ?? [],
            conceptualWeaknesses: marking.conceptualWeaknesses ?? [],
            improvementFocus: marking.improvementFocus,
            modelSolution,
            confidence: grade.confidence,
            stepResults: marking.stepResults ?? summaryItem?.stepResults ?? [],
            satisfiedSteps: marking.satisfiedSteps ?? summaryItem?.satisfiedSteps ?? [],
            missingSteps: marking.missingSteps ?? summaryItem?.missingSteps ?? [],
            position: grade.position ?? null,
          };
        })
      : (summary?.items ?? []).map((item) => ({ ...item, position: null as number | null }))
  ).sort(compareGradeDisplayOrder);

  // Drop sort-only position from the public report shape.
  const reportItems = items.map(({ position: _position, ...item }) => item);

  if (!summary && !reportItems.length) return null;

  const scorePossible = summary?.scorePossible
    ?? reportItems.reduce((sum, item) => sum + item.maxMarks, 0);
  const scoreEarned = summary?.scoreEarned
    ?? reportItems.reduce((sum, item) => sum + (item.awardedMarks ?? 0), 0);
  const scorePercent = summary?.scorePercent
    ?? (scorePossible > 0 ? Math.round((scoreEarned / scorePossible) * 100) : 0);

  return {
    scoreEarned,
    scorePossible,
    scorePercent,
    letterBand: summary?.letterBand ?? letterBand(scorePercent),
    verdict: summary?.verdict ?? 'Your graded report is ready.',
    improvementFocus: summary?.improvementFocus ?? 'Review the questions below with your teacher.',
    solutionsIncomplete:
      summary?.solutionsIncomplete ??
      reportItems.some((item) => !item.modelSolution?.steps?.length),
    items: reportItems,
  };
}

function letterBand(percent: number): string {
  if (percent >= 90) return 'A';
  if (percent >= 75) return 'B';
  if (percent >= 60) return 'C';
  if (percent >= 40) return 'D';
  return 'E';
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

export function buildGradingSummary(input: {
  studentName: string;
  assignmentTitle: string;
  submittedAt: Date | null;
  autoRelease: boolean;
  items: PerQuestionMarking[];
  hasAnswerKey: boolean;
  solutionsIncomplete?: boolean;
}): { summary: GradingSummary; studentReport: StudentGradingReport } {
  const gradedAt = new Date();
  const items = [...input.items].sort((a, b) =>
    compareQuestionNumbers(a.questionNumber, b.questionNumber),
  );
  const scorePossible = items.reduce((sum, item) => sum + item.maxMarks, 0);
  const scoreEarned = items.reduce((sum, item) => sum + (item.awardedMarks ?? 0), 0);
  const scorePercent = scorePossible > 0 ? Math.round((scoreEarned / scorePossible) * 100) : 0;

  let fullCount = 0;
  let partialCount = 0;
  let zeroCount = 0;
  let blankCount = 0;
  for (const item of items) {
    const awarded = item.awardedMarks ?? 0;
    if (awarded <= 0 && !item.needsReview) {
      blankCount += 1;
    } else if (awarded >= item.maxMarks) {
      fullCount += 1;
    } else if (awarded > 0) {
      partialCount += 1;
    } else {
      zeroCount += 1;
    }
  }

  const weaknesses: ConceptualWeakness[] = [];
  const strengths: string[] = [];
  for (const item of items) {
    for (const weakness of item.conceptualWeaknesses ?? []) {
      weaknesses.push(weakness);
    }
    for (const strength of item.strengths ?? []) {
      if (strength && !strengths.includes(strength)) strengths.push(strength);
    }
  }

  const severityRank = { major: 3, moderate: 2, minor: 1 } as const;
  weaknesses.sort((a, b) => severityRank[b.severity] - severityRank[a.severity]);
  const topWeakness = weaknesses[0];
  const weakConcepts = weaknesses.slice(0, 2).map((w) => ({ area: w.area, severity: w.severity }));

  const lostMarks = [...items]
    .filter((item) => (item.awardedMarks ?? 0) < item.maxMarks)
    .sort((a, b) => (a.awardedMarks ?? 0) - (b.awardedMarks ?? 0))
    .slice(0, 3)
    .map((item) => ({
      questionNumber: item.questionNumber,
      awarded: item.awardedMarks ?? 0,
      max: item.maxMarks,
      reason: truncate(item.markingRationale || item.overallFeedback || 'Needs review', 80),
    }));

  const flags: string[] = [];
  if (items.some((item) => (item.confidence ?? 1) < 0.7)) flags.push('LOW_OCR_CONFIDENCE');
  if (blankCount > 0) flags.push('INCOMPLETE_SUBMISSION');
  if (items.some((item) => item.needsReview)) flags.push('NEEDS_MANUAL_REVIEW');
  if (!input.hasAnswerKey) flags.push('NO_ANSWER_KEY');
  const solutionsIncomplete =
    input.solutionsIncomplete ??
    items.some((item) => !item.modelSolution?.steps?.length);
  if (solutionsIncomplete) flags.push('SOLUTIONS_INCOMPLETE');

  const verdict = scorePercent >= 75
    ? 'You did well on most questions. A few small things to fix.'
    : scorePercent >= 50
      ? 'Good try. Some parts were right, and some topics need more practice.'
      : 'This one was hard. Practice the topics below and try similar questions again.';

  const summary: GradingSummary = {
    studentName: input.studentName,
    assignmentTitle: input.assignmentTitle,
    scoreEarned,
    scorePossible,
    scorePercent,
    letterBand: letterBand(scorePercent),
    submittedAt: input.submittedAt?.toISOString() ?? null,
    gradedAt: gradedAt.toISOString(),
    verdict,
    attempt: {
      attempted: items.length - blankCount,
      totalQuestions: items.length,
      fullCount,
      partialCount,
      zeroCount,
      blankCount,
    },
    strength: strengths[0] ?? 'Shows good effort on the questions attempted.',
    priorityGap: topWeakness
      ? `${topWeakness.area}: ${truncate(topWeakness.description, 100)}`
      : 'No big problem areas found.',
    weakConcepts,
    lostMarks,
    nextStep: topWeakness?.remediation
      ?? items.find((item) => item.improvementFocus)?.improvementFocus
      ?? 'Go over the questions you got wrong before the next class.',
    flags,
    reviewStatus: 'PENDING',
    autoRelease: input.autoRelease,
    solutionsIncomplete,
  };

  const studentReport: StudentGradingReport = {
    scoreEarned,
    scorePossible,
    scorePercent,
    letterBand: summary.letterBand,
    verdict: summary.verdict,
    improvementFocus: summary.nextStep,
    solutionsIncomplete,
    items: items.map((item) => ({
      questionNumber: item.questionNumber,
      awardedMarks: item.awardedMarks,
      maxMarks: item.maxMarks,
      feedback: item.overallFeedback || item.markingRationale || '',
      prompt: item.prompt,
      ...(item.diagramImageUrls?.length ? { diagramImageUrls: item.diagramImageUrls } : {}),
      studentWork: item.studentWork ?? null,
      extractedAnswer: item.extractedAnswer ?? null,
      markingRationale: item.markingRationale,
      strengths: item.strengths ?? [],
      conceptualWeaknesses: item.conceptualWeaknesses ?? [],
      improvementFocus: item.improvementFocus,
      modelSolution: item.modelSolution ?? null,
      confidence: item.confidence ?? null,
      stepResults: item.stepResults ?? [],
      satisfiedSteps: item.satisfiedSteps ?? [],
      missingSteps: item.missingSteps ?? [],
    })),
  };

  return { summary, studentReport };
}

export function formatGradingSummaryBrief(summary: GradingSummary): string {
  const lines = [
    '────────────────────────────────────────',
    `${summary.studentName} · ${summary.assignmentTitle}`,
    `${summary.scoreEarned}/${summary.scorePossible} (${summary.scorePercent}%) · ${summary.letterBand}`,
    `Submitted: ${summary.submittedAt ?? '—'} · Graded: ${summary.gradedAt}`,
    '────────────────────────────────────────',
    '',
    'VERDICT (1 sentence)',
    summary.verdict,
    '',
    'ATTEMPT',
    `Answered ${summary.attempt.attempted}/${summary.attempt.totalQuestions} · Full marks ${summary.attempt.fullCount} · Partial ${summary.attempt.partialCount} · Zero ${summary.attempt.zeroCount} · Blank ${summary.attempt.blankCount}`,
    '',
    'STRENGTH',
    summary.strength,
    '',
    'PRIORITY GAP',
    summary.priorityGap,
    '',
    'WEAK CONCEPTS (max 2)',
    ...summary.weakConcepts.map((item) => `• ${item.area} — ${item.severity}`),
    '',
    'LOST MARKS (top 3 questions only)',
    ...summary.lostMarks.map((item) => `• Q${item.questionNumber}: ${item.awarded}/${item.max} — ${item.reason}`),
    '',
    'NEXT STEP (for teacher)',
    summary.nextStep,
    '',
    'FLAGS',
    summary.flags.length ? summary.flags.join(' | ') : '—',
    '',
    `Review: ${summary.reviewStatus} · Auto-release: ${summary.autoRelease ? 'ON' : 'OFF'}`,
    '────────────────────────────────────────',
  ];
  return lines.join('\n');
}
