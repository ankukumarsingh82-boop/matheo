export type GradeAssistExtractedQuestion = {
  questionNumber: string;
  questionLabel: string;
  question: string;
  passage?: string | null;
  confidence: number;
  questionType?: string;
};

export type GradeAssistQuestionSetup = {
  questions: GradeAssistExtractedQuestion[];
  questionPaperOcr?: { text: string; confidence?: number | null };
};

export type GradeAssistMarkRow = {
  questionNumber: string;
  maxMarks: number;
};

export type GradeAssistCandidateUpload = {
  id: string;
  name: string;
  files: File[];
};

export type CorrectorGradingSetup = {
  questions: Array<{
    questionNumber: string;
    questionLabel: string;
    question: string;
    passage?: string | null;
    confidence: number;
  }>;
  marks: Array<{ questionNumber: string; maxMarks: number }>;
};

export function buildGradingSetup(
  questions: GradeAssistExtractedQuestion[],
  marks: GradeAssistMarkRow[],
): CorrectorGradingSetup {
  return {
    questions: questions.map((question) => ({
      questionNumber: question.questionNumber,
      questionLabel: question.questionLabel || `Q${question.questionNumber}`,
      question: question.question,
      passage: question.passage ?? null,
      confidence: question.confidence ?? 0.8,
    })),
    marks: marks.map((row) => ({
      questionNumber: row.questionNumber,
      maxMarks: row.maxMarks,
    })),
  };
}
