export type ExtractedWorksheetQuestion = {
  id: string;
  body: string;
  questionType: string;
  options?: Array<{ key: string; text: string }>;
  answer?: string;
  marks?: number;
  questionNumber?: string;
  originalQuestionNumber?: string;
  passage?: string;
  extractionConfidence?: number;
  validationIssues?: string[];
  diagramText?: string;
  diagramSvg?: string;
  diagramVerifyStatus?: 'matched' | 'failed' | 'skipped';
  diagrams?: Array<{
    label?: string | null;
    diagramText: string;
    diagramSvg?: string | null;
    diagramVerifyStatus?: 'matched' | 'failed' | 'skipped';
  }>;
};

export type WorksheetSectionMeta = {
  id: string;
  label: string;
  questionType: string;
  marksPerQuestion: number;
  sectionPoints: number;
};

const DEFAULT_MARKS_PER_QUESTION = 5;

const SECTION_CONFIG: Record<
  string,
  { label: string; marksPerQuestion: number; order: number; matheoType: string }
> = {
  mcq: {
    label: 'Section A — Multiple Choice Questions',
    marksPerQuestion: DEFAULT_MARKS_PER_QUESTION,
    order: 0,
    matheoType: 'mcq',
  },
  short_answer: {
    label: 'Section B — Short Answer Questions',
    marksPerQuestion: DEFAULT_MARKS_PER_QUESTION,
    order: 1,
    matheoType: 'short',
  },
  very_short: {
    label: 'Section B — Very Short Answer Questions',
    marksPerQuestion: DEFAULT_MARKS_PER_QUESTION,
    order: 1,
    matheoType: 'very_short',
  },
  long_answer: {
    label: 'Section C — Long Answer Questions',
    marksPerQuestion: DEFAULT_MARKS_PER_QUESTION,
    order: 2,
    matheoType: 'long',
  },
  long: {
    label: 'Section D — Long Answer Questions',
    marksPerQuestion: DEFAULT_MARKS_PER_QUESTION,
    order: 2,
    matheoType: 'long',
  },
  case_study: {
    label: 'Section C — Case Study Questions',
    marksPerQuestion: DEFAULT_MARKS_PER_QUESTION,
    order: 2,
    matheoType: 'case_study',
  },
};

function sectionKeyForType(type: string): string {
  if (type === 'mcq') return 'section-a';
  if (type === 'very_short') return 'section-b';
  if (type === 'short' || type === 'short_answer') return 'section-c';
  if (type === 'long' || type === 'long_answer') return 'section-d';
  if (type === 'case_study') return 'section-d';
  return 'section-c';
}

function normalizeExtractType(type: string): string {
  const raw = type.toLowerCase();
  if (raw === 'mcq') return 'mcq';
  if (raw === 'very_short') return 'very_short';
  if (raw === 'short_answer' || raw === 'short') return 'short';
  if (raw === 'long_answer' || raw === 'long') return 'long';
  if (raw === 'case_study') return 'case_study';
  return 'short';
}

export function buildWorksheetSectionsFromExtracted(
  questions: ExtractedWorksheetQuestion[],
): { sections: WorksheetSectionMeta[]; questions: Array<ExtractedWorksheetQuestion & { sectionId: string }> } {
  const buckets = new Map<string, WorksheetSectionMeta & { order: number }>();
  const enriched: Array<ExtractedWorksheetQuestion & { sectionId: string }> = [];

  for (const question of questions) {
    const normalizedType = normalizeExtractType(String(question.questionType));
    const cfg = SECTION_CONFIG[normalizedType] ?? SECTION_CONFIG.short_answer;
    const sectionId = sectionKeyForType(normalizedType);

    if (!buckets.has(sectionId)) {
      buckets.set(sectionId, {
        id: sectionId,
        label: cfg.label,
        questionType: cfg.matheoType,
        marksPerQuestion: question.marks ?? cfg.marksPerQuestion,
        sectionPoints: 0,
        order: cfg.order,
      });
    }

    const section = buckets.get(sectionId)!;
    const marks = question.marks ?? section.marksPerQuestion;
    section.sectionPoints += marks;
    enriched.push({
      ...question,
      questionType: cfg.matheoType as ExtractedWorksheetQuestion['questionType'],
      marks,
      sectionId,
    });
  }

  const sections = [...buckets.values()]
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...section }) => section);

  return { sections, questions: enriched };
}

export function summarizeExtractedSections(sections: WorksheetSectionMeta[], questionCount: number) {
  const totalPoints = sections.reduce((sum, section) => sum + section.sectionPoints, 0);
  return {
    sectionCount: sections.length,
    itemCount: questionCount,
    totalPoints,
  };
}
