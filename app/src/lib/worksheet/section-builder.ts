import type {
  WorksheetQuestionItem,
  WorksheetQuestionSnapshot,
  WorksheetQuestionType,
  WorksheetSection,
} from './worksheet-document';

const DEFAULT_MARKS_PER_QUESTION = 5;

const SECTION_CONFIG: Record<
  WorksheetQuestionType,
  { label: string; marksPerQuestion: number; order: number }
> = {
  mcq: {
    label: 'Section A — Multiple Choice Questions',
    marksPerQuestion: DEFAULT_MARKS_PER_QUESTION,
    order: 0,
  },
  short_answer: {
    label: 'Section B — Short Answer Questions',
    marksPerQuestion: DEFAULT_MARKS_PER_QUESTION,
    order: 1,
  },
  long_answer: {
    label: 'Section C — Long Answer Questions',
    marksPerQuestion: DEFAULT_MARKS_PER_QUESTION,
    order: 2,
  },
  case_study: {
    label: 'Section C — Long Answer Questions',
    marksPerQuestion: DEFAULT_MARKS_PER_QUESTION,
    order: 2,
  },
};

function sectionKeyForType(type: WorksheetQuestionType): string {
  if (type === 'mcq') return 'section-a';
  if (type === 'short_answer') return 'section-b';
  return 'section-c';
}

export function snapshotToQuestionItem(
  snapshot: WorksheetQuestionSnapshot,
  order: number,
): WorksheetQuestionItem {
  const cfg = SECTION_CONFIG[snapshot.questionType];
  return {
    id: snapshot.id,
    source: snapshot.source,
    originalContent: snapshot,
    marks: snapshot.marks ?? cfg.marksPerQuestion,
    order,
  };
}

export function buildSections(questions: WorksheetQuestionSnapshot[]): WorksheetSection[] {
  const buckets = new Map<string, WorksheetSection>();

  for (const q of questions) {
    const cfg = SECTION_CONFIG[q.questionType];
    const key = sectionKeyForType(q.questionType);

    if (!buckets.has(key)) {
      buckets.set(key, {
        id: key,
        label: cfg.label,
        marksPerQuestion: cfg.marksPerQuestion,
        questions: [],
      });
    }

    const section = buckets.get(key)!;
    const order = section.questions.length;
    section.questions.push(snapshotToQuestionItem(q, order));
  }

  return [...buckets.values()].sort((a, b) => {
    const orderA = SECTION_CONFIG[getDominantType(a)].order;
    const orderB = SECTION_CONFIG[getDominantType(b)].order;
    return orderA - orderB;
  });
}

function getDominantType(section: WorksheetSection): WorksheetQuestionType {
  const first = section.questions[0];
  if (!first) return 'short_answer';
  return first.originalContent.questionType;
}

export function sectionTotalMarks(section: WorksheetSection): number {
  return section.questions.reduce((sum, q) => sum + q.marks, 0);
}
