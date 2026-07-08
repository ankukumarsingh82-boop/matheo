import type { WorksheetQuestion } from '@prisma/client';

export type CorrectorQuestionMarks = {
  questionNumber: string;
  maxMarks: number;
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
};

export function questionNumberForWorksheetQuestion(question: WorksheetQuestion): string {
  if (question.questionRef?.trim()) return question.questionRef.trim();
  return String(question.position + 1);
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

  return { questions: setupQuestions, marks };
}
