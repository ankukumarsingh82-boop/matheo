import {
  CASE_STUDY_MAX_SUBPARTS,
  parseCaseStudySubQuestions,
} from './case-study-parts.util';

export type QuickCaseStudyPersist = {
  split: boolean;
  prompt: string;
  passage?: string;
  trimmedSubQuestions?: Array<{
    body: string;
    questionNumber?: string;
    marks: number | null;
    questionType: 'short_answer';
  }>;
};

function trimText(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Worksheet prompt/passage for Quick Generate. Stem remains `body`; split only when sub_questions exist. */
export function resolveQuickCaseStudyPersist(args: {
  questionType: string;
  body: string;
  casePassage?: string | null;
  subQuestions: unknown;
}): QuickCaseStudyPersist {
  const body = trimText(args.body);
  if (args.questionType !== 'case_study') {
    return { split: false, prompt: body };
  }

  const parts = parseCaseStudySubQuestions(args.subQuestions, {
    maxParts: CASE_STUDY_MAX_SUBPARTS,
  });
  if (!parts.length) {
    return { split: false, prompt: body };
  }

  const passage = trimText(args.casePassage) || body;
  return {
    split: true,
    prompt: passage,
    passage,
    trimmedSubQuestions: parts.map((part) => ({
      body: part.body,
      questionNumber: part.questionNumber,
      marks: part.marks ?? null,
      questionType: 'short_answer',
    })),
  };
}
