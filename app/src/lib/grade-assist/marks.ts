import { isMcqBody } from '../worksheet/mcq-body-parser';
import type { GradeAssistExtractedQuestion, GradeAssistMarkRow } from './types';

export function inferQuestionType(question: GradeAssistExtractedQuestion): string {
  if (question.questionType === 'mcq' || isMcqBody(question.question)) return 'mcq';
  if (question.question.length > 280) return 'long_answer';
  return 'short_answer';
}

export function defaultMaxMarks(question: GradeAssistExtractedQuestion): number {
  return inferQuestionType(question) === 'mcq' ? 1 : 5;
}

export function buildDefaultMarks(questions: GradeAssistExtractedQuestion[]): GradeAssistMarkRow[] {
  return questions.map((question) => ({
    questionNumber: question.questionNumber,
    maxMarks: defaultMaxMarks(question),
  }));
}

export function normalizeExtractedQuestions(
  raw: Array<Record<string, unknown>>,
): GradeAssistExtractedQuestion[] {
  return raw.map((item, index) => {
    const questionNumber = String(item.questionNumber ?? index + 1);
    return {
      questionNumber,
      questionLabel: String(item.questionLabel ?? `Q${questionNumber}`),
      question: String(item.question ?? ''),
      passage: typeof item.passage === 'string' ? item.passage : null,
      confidence: typeof item.confidence === 'number' ? item.confidence : 0.8,
      questionType: typeof item.questionType === 'string' ? item.questionType : undefined,
    };
  });
}
