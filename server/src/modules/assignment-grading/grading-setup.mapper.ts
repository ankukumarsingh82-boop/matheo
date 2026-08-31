import type { WorksheetQuestion } from '@prisma/client';
import { parseCaseStudySubQuestions } from '../teacher-classroom/case-study-parts.util';
import { parseWorksheetQuestionOptions } from '../teacher-classroom/worksheet-question-options';

export type CorrectorQuestionMarks = {
  questionNumber: string;
  maxMarks: number;
};

export type SolutionStep = {
  id: string;
  text: string;
};

/** Model solution stored on WorksheetQuestion.solution and injected into marking. */
export type QuestionSolution = {
  steps: SolutionStep[];
  /** Continuous textbook-style write-up. Legacy rows may omit this. */
  solution?: string | null;
  finalAnswer?: string | null;
  keyIdea?: string | null;
};

export type ModelSolution = QuestionSolution & { questionNumber: string };

function joinSolutionSteps(steps: SolutionStep[]): string {
  return steps
    .map((step) => step.text.trim())
    .filter(Boolean)
    .join('\n\n');
}

/** Body shown to students: continuous text, else joined legacy steps. */
export function modelSolutionBody(
  solution: Pick<QuestionSolution, 'steps' | 'solution'> | null | undefined,
): string {
  if (!solution) return '';
  const continuous = solution.solution?.trim();
  if (continuous) return continuous;
  return joinSolutionSteps(solution.steps);
}

/**
 * Parse a WorksheetQuestion.solution Json column into a typed solution, or null.
 * When the Corrector returns a finalAnswer (or keyIdea) but empty steps — common
 * for MCQs — synthesize a minimal 1-step solution so "See solution" can still open.
 */
export function parseQuestionSolution(value: unknown): QuestionSolution | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const finalAnswer = typeof record.finalAnswer === 'string' ? record.finalAnswer : null;
  const keyIdea = typeof record.keyIdea === 'string' ? record.keyIdea : null;
  const continuous =
    typeof record.solution === 'string' && record.solution.trim()
      ? record.solution.trim()
      : '';

  const steps: SolutionStep[] = [];
  if (Array.isArray(record.steps)) {
    for (const raw of record.steps) {
      if (!raw || typeof raw !== 'object') return null;
      const step = raw as Record<string, unknown>;
      if (typeof step.id !== 'string' || typeof step.text !== 'string') return null;
      const text = step.text.trim();
      if (!text) continue;
      steps.push({ id: step.id, text });
    }
  }

  if (!steps.length) {
    if (continuous) {
      steps.push({ id: 's1', text: continuous });
    } else {
      const answerText = finalAnswer?.trim() || '';
      const ideaText = keyIdea?.trim() || '';
      if (answerText) {
        steps.push({ id: 'answer', text: answerText });
      } else if (ideaText) {
        steps.push({ id: 'key-idea', text: ideaText });
      } else {
        return null;
      }
    }
  }

  return {
    steps,
    solution: continuous || joinSolutionSteps(steps),
    finalAnswer,
    keyIdea,
  };
}

/** Normalize a Corrector solve payload before persisting (same rules as parse). */
export function normalizeModelSolution(
  solved: Pick<ModelSolution, 'steps' | 'finalAnswer' | 'keyIdea' | 'solution'>,
): QuestionSolution | null {
  return parseQuestionSolution({
    solution: solved.solution ?? null,
    steps: solved.steps ?? [],
    finalAnswer: solved.finalAnswer ?? null,
    keyIdea: solved.keyIdea ?? null,
  });
}

export type CorrectorExtractedQuestion = {
  questionNumber: string;
  questionLabel: string;
  question: string;
  passage?: string | null;
  confidence: number;
  /** Internal choice ("OR"): student answers either branch for the same marks. */
  hasInternalChoice?: boolean;
  orBranches?: Array<{ label: string; text: string }>;
  /** Teacher-attached diagram URLs persisted at publish; resolved to bytes at mark time. */
  referenceImageUrls?: string[];
  /** Inline image payloads for corrector marking (base64). */
  referenceImages?: Array<{
    mimeType: string;
    dataBase64: string;
    label?: string | null;
  }>;
  /** Injected model solution the marker uses as the answer key. */
  solution?: QuestionSolution | null;
  /**
   * Publish-time paper-figure caption for extract/mark/solve only.
   * Never concatenated into `question` before homework OCR.
   */
  diagramCaption?: string;
};

export type CorrectorGradingSetup = {
  questions: CorrectorExtractedQuestion[];
  marks: CorrectorQuestionMarks[];
  /** NCERT class 1–12 from classroom gradeLevel; optional for older clients. */
  classLevel?: number | null;
  /** Stored class subject (math/science/physics). Omitted → math prompt pack. */
  subject?: string | null;
};

/** Map Prisma GradeLevel (CLASS_7) to a numeric class level for the corrector. */
export function gradeLevelToClassNumber(gradeLevel: string | null | undefined): number | undefined {
  if (!gradeLevel) return undefined;
  const match = String(gradeLevel).match(/CLASS_(\d+)/);
  if (!match) return undefined;
  const n = Number(match[1]);
  return Number.isFinite(n) && n >= 1 && n <= 12 ? n : undefined;
}

const QUESTION_VERB_RE =
  /\b(find|prove|show|calculate|evaluate|determine|solve|differentiate|integrate|simplify|verify|establish|derive|state|define|distinguish|justify|if\s+.+\s+then)\b/i;

/** Drop machine [TABLE] wrappers; keep the GFM rows for the marker. */
export function stripTableWrappers(prompt: string): string {
  return prompt
    .replace(/\[TABLE\]\s*/gi, '')
    .replace(/\s*\[\/TABLE\]/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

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
    (/\b(mathematics|maths|physics|science|mob\.|colony)\b/i.test(lower) ||
      (/\bschool\b/i.test(lower) && !/\bto\s+school\b/i.test(lower)) ||
      /\bm\.?m\.?\s*\d+/i.test(lower))
  ) {
    return true;
  }
  return false;
}

/** Remove exam title/header rows (preserves original question numbers). */
export function filterExamHeaderQuestions<T extends { body: string; questionNumber?: string }>(
  questions: T[],
): T[] {
  const gradable = questions.filter((question) => !isExamHeaderPrompt(question.body));
  if (!gradable.length || gradable.length === questions.length) {
    return questions;
  }
  return gradable;
}

/** Prefer paper-printed number from metadata.originalQuestionNumber when present. */
export function readOriginalQuestionNumber(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const raw = (metadata as Record<string, unknown>).originalQuestionNumber;
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed || null;
  }
  return null;
}

export function questionNumberForWorksheetQuestion(question: WorksheetQuestion): string {
  const fromMetadata = readOriginalQuestionNumber(question.metadata);
  if (fromMetadata) return fromMetadata;
  if (question.questionRef?.trim()) return question.questionRef.trim();
  return String(question.position + 1);
}

function uniqueQuestionNumber(
  preferred: string,
  position: number,
  used: Set<string>,
): string {
  if (!used.has(preferred)) return preferred;
  const byPosition = String(position + 1);
  if (!used.has(byPosition)) return byPosition;
  let suffix = 2;
  while (used.has(`${preferred}-${suffix}`)) suffix += 1;
  return `${preferred}-${suffix}`;
}

export function optionalSetupFields(setup: CorrectorGradingSetup): Pick<CorrectorGradingSetup, 'classLevel' | 'subject'> {
  return {
    ...(setup.classLevel != null ? { classLevel: setup.classLevel } : {}),
    ...(setup.subject ? { subject: setup.subject } : {}),
  };
}

export type SanitizedGradingSetup = {
  setup: CorrectorGradingSetup;
  /** Corrector numbering → original worksheet question number */
  questionNumberMap: Map<string, string>;
};

/** Drop title/header rows; keep surviving question numbers (paper labels). */
export function sanitizeGradingSetup(setup: CorrectorGradingSetup): SanitizedGradingSetup {
  const gradableIndices: number[] = [];
  setup.questions.forEach((question, index) => {
    if (!isExamHeaderPrompt(question.question)) {
      gradableIndices.push(index);
    }
  });

  if (gradableIndices.length === setup.questions.length) {
    return {
      setup: {
        questions: setup.questions,
        marks: setup.marks,
        ...optionalSetupFields(setup),
      },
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
  const questionNumberMap = new Map<string, string>();

  for (const sourceIndex of gradableIndices) {
    const source = setup.questions[sourceIndex];
    const originalNumber = source.questionNumber;
    questions.push({
      ...source,
      questionNumber: originalNumber,
      questionLabel: source.questionLabel || `Q${originalNumber}`,
    });
    marks.push({
      questionNumber: originalNumber,
      maxMarks: marksByNumber.get(originalNumber) ?? 1,
    });
    questionNumberMap.set(originalNumber, originalNumber);
  }

  return {
    setup: {
      questions,
      marks,
      ...optionalSetupFields(setup),
    },
    questionNumberMap,
  };
}

/**
 * Stem + MCQ choices + case-study parts. Same string mark and solve send.
 * Diagram captions stay separate (`collectReadyDiagramCaption`) so OCR never
 * sees them; solve/mark fold them in afterwards.
 */
export function assembleQuestionText(
  question: Pick<WorksheetQuestion, 'prompt' | 'options' | 'kind' | 'metadata' | 'solution'>,
): string {
  const metadata = (question.metadata ?? {}) as Record<string, unknown>;
  const prompt = question.prompt.trim();
  const caseStudyParts = parseCaseStudySubQuestions(
    metadata.subQuestions ??
      (question.solution && typeof question.solution === 'object'
        ? (question.solution as Record<string, unknown>).subParts
        : undefined),
  );
  let questionText =
    caseStudyParts.length > 0
      ? [
          prompt,
          ...caseStudyParts.map(
            (part) =>
              `${part.questionNumber ? `${part.questionNumber} ` : ''}${part.body}`.trim(),
          ),
        ]
          .filter(Boolean)
          .join('\n\n')
      : prompt;
  const mcqOptions = parseWorksheetQuestionOptions(
    question.options,
    question.prompt,
    typeof metadata.questionType === 'string' ? metadata.questionType : null,
    question.kind,
  );
  if (mcqOptions?.length) {
    const optionsBlock = mcqOptions
      .map((option) => `(${option.key}) ${option.text}`.trim())
      .join('\n');
    questionText = `${questionText}\n\n${optionsBlock}`.trim();
  }
  return stripTableWrappers(questionText);
}

export function buildGradingSetupFromWorksheetQuestions(
  questions: WorksheetQuestion[],
  marksByQuestionId: Map<string, number>,
  classLevel?: number | null,
  subject?: string | null,
): CorrectorGradingSetup {
  const sorted = [...questions].sort((a, b) => a.position - b.position);
  const setupQuestions: CorrectorExtractedQuestion[] = [];
  const marks: CorrectorQuestionMarks[] = [];
  const usedNumbers = new Set<string>();

  for (const question of sorted) {
    const preferred = questionNumberForWorksheetQuestion(question);
    const questionNumber = uniqueQuestionNumber(preferred, question.position, usedNumbers);
    usedNumbers.add(questionNumber);
    const metadata = (question.metadata ?? {}) as Record<string, unknown>;
    let questionText = assembleQuestionText(question);
    const referenceImageUrls = collectDiagramImageUrls(metadata);
    const orBranches = parseMetadataOrBranches(metadata.orBranches);
    setupQuestions.push({
      questionNumber,
      questionLabel: `Q${questionNumber}`,
      question: questionText,
      passage: typeof metadata.passage === 'string' ? metadata.passage : null,
      confidence: 1,
      ...(referenceImageUrls.length ? { referenceImageUrls } : {}),
      ...(orBranches ? { hasInternalChoice: true, orBranches } : {}),
    });
    marks.push({
      questionNumber,
      maxMarks: marksByQuestionId.get(question.id) ?? question.marks ?? 1,
    });
  }

  return sanitizeGradingSetup({
    questions: setupQuestions,
    marks,
    ...(classLevel != null ? { classLevel } : {}),
    ...(subject ? { subject } : {}),
  }).setup;
}

/** Parse metadata.orBranches persisted at worksheet-draft creation. */
export function parseMetadataOrBranches(
  raw: unknown,
): Array<{ label: string; text: string }> | null {
  if (!Array.isArray(raw)) return null;
  const branches = raw
    .map((entry, index) => {
      const branch = (entry ?? {}) as Record<string, unknown>;
      let text = typeof branch.text === 'string' ? branch.text.trim() : '';
      const label =
        typeof branch.label === 'string' && branch.label.trim()
          ? branch.label.trim()
          : index === 0
            ? 'A'
            : 'B';
      if (Array.isArray(branch.subParts)) {
        for (const part of branch.subParts) {
          const piece = String(part ?? '').trim();
          if (!piece) continue;
          if (!text.toLowerCase().includes(piece.toLowerCase())) {
            text = text ? `${text}\n${piece}` : piece;
          }
        }
      }
      return text ? { label, text } : null;
    })
    .filter((branch): branch is { label: string; text: string } => branch != null);
  return branches.length === 2 ? branches : null;
}

export function collectDiagramImageUrls(metadata: Record<string, unknown>): string[] {
  const urls: string[] = [];
  if (Array.isArray(metadata.diagramImageUrls)) {
    for (const raw of metadata.diagramImageUrls) {
      if (typeof raw === 'string' && raw.trim()) urls.push(raw.trim());
    }
  }
  if (Array.isArray(metadata.diagrams)) {
    for (const raw of metadata.diagrams) {
      const diagram = (raw ?? {}) as Record<string, unknown>;
      if (typeof diagram.diagramImageUrl === 'string' && diagram.diagramImageUrl.trim()) {
        urls.push(diagram.diagramImageUrl.trim());
      }
    }
  }
  return [...new Set(urls)];
}

/** Publish-time captions only — used by solve/mark, never shown to students/teachers. */
export function collectReadyDiagramCaption(metadata: Record<string, unknown>): string {
  if (metadata.diagramTextStatus === 'failed') return '';
  const fromParts = Array.isArray(metadata.diagrams)
    ? metadata.diagrams
        .map((raw) => {
          const diagram = (raw ?? {}) as Record<string, unknown>;
          return typeof diagram.diagramText === 'string' ? diagram.diagramText.trim() : '';
        })
        .filter(Boolean)
        .join('\n\n')
    : '';
  if (fromParts) return fromParts;
  return typeof metadata.diagramText === 'string' ? metadata.diagramText.trim() : '';
}

/** Marker/extract/solve: printed stem plus publish-time figure caption. */
export function appendDiagramCaptionToStem(
  stem: string,
  caption?: string | null,
): string {
  const text = (stem ?? '').trim();
  const cap = (caption ?? '').trim();
  if (!cap) return text;
  return text ? `${text}\n\n${cap}` : cap;
}

/** Homework OCR payload — printed stems only, never diagramCaption or solutions. */
export function toOcrSetupQuestions(questions: CorrectorExtractedQuestion[]) {
  return questions.map((question) => ({
    questionNumber: question.questionNumber,
    questionLabel: question.questionLabel,
    question: question.question,
    ...(question.passage != null ? { passage: question.passage } : {}),
    ...(question.hasInternalChoice ? { hasInternalChoice: true } : {}),
    ...(question.orBranches?.length ? { orBranches: question.orBranches } : {}),
  }));
}

/** Extract pairing payload — stem + caption, no base64 diagram refs or solutions. */
export function toExtractSetupQuestions(questions: CorrectorExtractedQuestion[]) {
  return questions.map((question) => ({
    questionNumber: question.questionNumber,
    questionLabel: question.questionLabel,
    question: appendDiagramCaptionToStem(question.question, question.diagramCaption),
    confidence: question.confidence,
    ...(question.passage != null ? { passage: question.passage } : {}),
    ...(question.hasInternalChoice ? { hasInternalChoice: true } : {}),
    ...(question.orBranches?.length ? { orBranches: question.orBranches } : {}),
  }));
}

/** Mark payload — caption folded into question; keep referenceImages. */
export function toMarkingSetup(setup: CorrectorGradingSetup): CorrectorGradingSetup {
  return {
    ...setup,
    questions: setup.questions.map((question) => {
      const { diagramCaption, ...rest } = question;
      return {
        ...rest,
        question: appendDiagramCaptionToStem(question.question, diagramCaption),
      };
    }),
  };
}

/**
 * Remove a marker-only diagram caption that was appended to a question stem.
 * Safe no-op when caption is empty or not a trailing suffix of the prompt.
 */
export function stripDiagramCaptionFromPrompt(prompt: string, caption: string): string {
  const text = (prompt ?? '').trim();
  const cap = (caption ?? '').trim();
  if (!text || !cap) return text;
  if (text === cap) return '';
  const suffix = `\n\n${cap}`;
  if (text.endsWith(suffix)) {
    return text.slice(0, -suffix.length).trim();
  }
  return text;
}
