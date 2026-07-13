import type { WorksheetQuestion } from '@prisma/client';

export type CorrectorQuestionMarks = {
  questionNumber: string;
  maxMarks: number;
};

export type CorrectorMarkingPlanStep = {
  stepId: string;
  order: number;
  criterion: string;
  marks: number;
};

export type CorrectorQuestionMarkingPlan = {
  questionNumber: string;
  questionType: 'MCQ' | 'SHORT_ANSWER' | 'LONG_ANSWER' | 'NUMERIC';
  maxMarks: number;
  steps: CorrectorMarkingPlanStep[];
  modelSolution?: string | null;
  correctOption?: string | null;
};

export type CorrectorExtractedQuestion = {
  questionNumber: string;
  questionLabel: string;
  question: string;
  passage?: string | null;
  confidence: number;
};

export type CorrectorGradingSetup = {
  questions: CorrectorExtractedQuestion[];
  marks: CorrectorQuestionMarks[];
  markingPlans?: CorrectorQuestionMarkingPlan[];
  markingPlansStatus?: 'not_required' | 'pending' | 'generating' | 'ready' | 'failed';
  markingPlansSource?: 'deterministic' | 'llm';
  markingPlansGeneratedAt?: string | null;
  markingPlansError?: string | null;
};

export function attachMarkingPlanGenerationMeta(
  setup: CorrectorGradingSetup,
  status: CorrectorGradingSetup['markingPlansStatus'] = 'pending',
): CorrectorGradingSetup {
  return {
    ...setup,
    markingPlansStatus: status,
    markingPlansSource: setup.markingPlansSource ?? 'deterministic',
    markingPlansGeneratedAt: setup.markingPlansGeneratedAt ?? null,
    markingPlansError: setup.markingPlansError ?? null,
  };
}

function gradingSetupMetaFields(setup: CorrectorGradingSetup): Pick<
  CorrectorGradingSetup,
  'markingPlansStatus' | 'markingPlansSource' | 'markingPlansGeneratedAt' | 'markingPlansError'
> {
  return {
    markingPlansStatus: setup.markingPlansStatus,
    markingPlansSource: setup.markingPlansSource,
    markingPlansGeneratedAt: setup.markingPlansGeneratedAt,
    markingPlansError: setup.markingPlansError,
  };
}

const MCQ_OPTION_RE =
  /(?:\([a-d]\)|\([A-D]\)|(?:^|\s)[a-d][\).:]|(?:^|\s)[A-D][\).:])/im;

const QUESTION_TYPE_MCQ_HINT =
  /\b(choose|select|which of the following|correct option)\b/i;
const QUESTION_TYPE_NUMERIC_HINT =
  /\b(find the value|calculate|evaluate|compute)\b/i;

export type QuestionMarkingType = CorrectorQuestionMarkingPlan['questionType'];

export function detectQuestionMarkingType(
  question: string,
  maxMarks: number,
): QuestionMarkingType {
  const optionCount = (question.match(new RegExp(MCQ_OPTION_RE.source, 'gim')) ?? []).length;
  if (maxMarks <= 1 && optionCount >= 2) return 'MCQ';
  if (QUESTION_TYPE_MCQ_HINT.test(question) && optionCount >= 2) return 'MCQ';
  if (maxMarks <= 2 && !QUESTION_TYPE_NUMERIC_HINT.test(question)) return 'SHORT_ANSWER';
  if (QUESTION_TYPE_NUMERIC_HINT.test(question) && maxMarks <= 3) return 'NUMERIC';
  return 'LONG_ANSWER';
}

function defaultMarkingPlanSteps(
  questionType: QuestionMarkingType,
  maxMarks: number,
): CorrectorMarkingPlanStep[] {
  if (questionType === 'MCQ') {
    return [{ stepId: 'S1', order: 1, criterion: 'Correct option selected', marks: maxMarks }];
  }

  if (maxMarks <= 1) {
    return [{ stepId: 'S1', order: 1, criterion: 'Correct answer', marks: maxMarks }];
  }

  if (maxMarks <= 2) {
    const workingMarks = Math.max(0.5, maxMarks - 0.5);
    return [
      { stepId: 'S1', order: 1, criterion: 'Correct method or working', marks: workingMarks },
      { stepId: 'S2', order: 2, criterion: 'Correct final answer', marks: maxMarks - workingMarks },
    ];
  }

  const setupMarks = Math.round(maxMarks * 0.25 * 100) / 100;
  let algebraMarks = Math.round(maxMarks * 0.5 * 100) / 100;
  let finalMarks = Math.round((maxMarks - setupMarks - algebraMarks) * 100) / 100;
  if (finalMarks <= 0) {
    finalMarks = 0.5;
    algebraMarks = maxMarks - setupMarks - finalMarks;
  }

  return [
    { stepId: 'S1', order: 1, criterion: 'Correct setup / identification of method', marks: setupMarks },
    { stepId: 'S2', order: 2, criterion: 'Correct intermediate working / algebra', marks: algebraMarks },
    { stepId: 'S3', order: 3, criterion: 'Correct final answer', marks: finalMarks },
  ];
}

/** Instant rule-based marking plans — no LLM call (used at publish for fast UX). */
export function buildDeterministicMarkingPlans(
  setup: Pick<CorrectorGradingSetup, 'questions' | 'marks'>,
): CorrectorQuestionMarkingPlan[] {
  const marksByNumber = new Map(setup.marks.map((mark) => [mark.questionNumber, mark.maxMarks]));

  return setup.questions.map((question) => {
    const maxMarks = marksByNumber.get(question.questionNumber) ?? 1;
    const questionType = detectQuestionMarkingType(question.question, maxMarks);
    return {
      questionNumber: question.questionNumber,
      questionType,
      maxMarks,
      steps: defaultMarkingPlanSteps(questionType, maxMarks),
      modelSolution: null,
      correctOption: null,
    };
  });
}

const QUESTION_VERB_RE =
  /\b(find|prove|show|calculate|evaluate|determine|solve|differentiate|integrate|simplify|verify|establish|derive|if\s+.+\s+then)\b/i;

/** Exam title / header blocks extracted from PDFs — not gradable questions. */
export function isExamHeaderPrompt(prompt: string): boolean {
  const stripped = prompt.trim();
  if (!stripped) return true;

  const lower = stripped.toLowerCase();
  const hasMath =
    /\\frac|\\sin|\\cos|\\tan|\\log|=\s*[^=]|\$[^$]+\$|\\\(|\\\[/i.test(stripped);
  const hasQuestionMark = stripped.includes('?');

  if (/\bmm\s*:/i.test(stripped) && !hasMath) return true;
  if (
    /\b(test|examination|question\s*paper)\b/i.test(lower) &&
    !hasQuestionMark &&
    !QUESTION_VERB_RE.test(stripped)
  ) {
    return true;
  }
  if (
    stripped.length < 220 &&
    !hasMath &&
    !QUESTION_VERB_RE.test(stripped) &&
    (/\b(mathematics|maths|mob\.|colony|school)\b/i.test(lower) || /\bm\.?m\.?\s*\d+/i.test(lower))
  ) {
    return true;
  }
  return false;
}

/** Remove exam title/header rows and renumber remaining questions 1…n. */
export function filterExamHeaderQuestions<T extends { body: string; questionNumber?: string }>(
  questions: T[],
): T[] {
  const gradable = questions.filter((question) => !isExamHeaderPrompt(question.body));
  if (!gradable.length || gradable.length === questions.length) {
    return questions;
  }
  return gradable.map((question, index) => ({
    ...question,
    questionNumber: String(index + 1),
  }));
}

export function questionNumberForWorksheetQuestion(question: WorksheetQuestion): string {
  if (question.questionRef?.trim()) return question.questionRef.trim();
  return String(question.position + 1);
}

export type SanitizedGradingSetup = {
  setup: CorrectorGradingSetup;
  /** Corrector numbering → original worksheet question number */
  questionNumberMap: Map<string, string>;
};

/** Drop title/header rows and renumber gradable questions 1…n (matches AmitSirWork). */
export function sanitizeGradingSetup(setup: CorrectorGradingSetup): SanitizedGradingSetup {
  const gradableIndices: number[] = [];
  setup.questions.forEach((question, index) => {
    if (!isExamHeaderPrompt(question.question)) {
      gradableIndices.push(index);
    }
  });

  if (gradableIndices.length === setup.questions.length) {
    return {
      setup,
      questionNumberMap: new Map(
        setup.questions.map((question) => [question.questionNumber, question.questionNumber]),
      ),
    };
  }

  const marksByNumber = new Map(
    setup.marks.map((mark) => [mark.questionNumber, mark.maxMarks]),
  );

  const questions: CorrectorExtractedQuestion[] = [];
  const marks: CorrectorQuestionMarks[] = [];
  const markingPlans: CorrectorQuestionMarkingPlan[] = [];
  const questionNumberMap = new Map<string, string>();

  gradableIndices.forEach((sourceIndex, targetIndex) => {
    const source = setup.questions[sourceIndex];
    const newNumber = String(targetIndex + 1);
    const originalNumber = source.questionNumber;
    questions.push({
      ...source,
      questionNumber: newNumber,
      questionLabel: `Q${newNumber}`,
    });
    marks.push({
      questionNumber: newNumber,
      maxMarks: marksByNumber.get(originalNumber) ?? 1,
    });
    const sourcePlan = setup.markingPlans?.find((plan) => plan.questionNumber === originalNumber);
    if (sourcePlan) {
      markingPlans.push({ ...sourcePlan, questionNumber: newNumber });
    }
    questionNumberMap.set(newNumber, originalNumber);
  });

  return { setup: { questions, marks, markingPlans, ...gradingSetupMetaFields(setup) }, questionNumberMap };
}

export function setupForCorrectorGrading(setup: CorrectorGradingSetup): CorrectorGradingSetup {
  return {
    ...setup,
    markingPlans: [],
    markingPlansStatus: 'not_required',
    markingPlansSource: undefined,
    markingPlansGeneratedAt: null,
    markingPlansError: null,
  };
}

export function buildGradingSetupFromWorksheetQuestions(
  questions: WorksheetQuestion[],
  marksByQuestionId: Map<string, number>,
): CorrectorGradingSetup {
  const sorted = [...questions].sort((a, b) => a.position - b.position);
  const setupQuestions: CorrectorExtractedQuestion[] = [];
  const marks: CorrectorQuestionMarks[] = [];

  for (const question of sorted) {
    const questionNumber = questionNumberForWorksheetQuestion(question);
    const metadata = (question.metadata ?? {}) as Record<string, unknown>;
    setupQuestions.push({
      questionNumber,
      questionLabel: `Q${questionNumber}`,
      question: question.prompt,
      passage: typeof metadata.passage === 'string' ? metadata.passage : null,
      confidence: 1,
    });
    marks.push({
      questionNumber,
      maxMarks: marksByQuestionId.get(question.id) ?? question.marks ?? 1,
    });
  }

  return sanitizeGradingSetup({
    questions: setupQuestions,
    marks,
    markingPlansStatus: 'not_required',
    markingPlansSource: undefined,
    markingPlansGeneratedAt: null,
    markingPlansError: null,
  }).setup;
}
