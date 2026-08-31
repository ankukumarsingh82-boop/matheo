export type QuickSectionQuestionType = 'mcq' | 'very_short' | 'short' | 'long' | 'case_study';

export type QuickWorksheetSection = {
  id: string;
  label: string;
  questionType: QuickSectionQuestionType;
  questionCount: number;
  marksPerQuestion: number;
};

export type QuickDifficulty = 'easy' | 'medium' | 'hard' | 'mixed';

function cloneSections(sections: QuickWorksheetSection[]): QuickWorksheetSection[] {
  return sections.map((section) => ({ ...section }));
}

export const SECTION_TYPE_OPTIONS: Array<{
  value: QuickSectionQuestionType;
  label: string;
  color: string;
}> = [
  { value: 'mcq', label: 'Multiple Choice', color: '#7c3aed' },
  { value: 'very_short', label: 'Very Short Answer', color: '#ca8a04' },
  { value: 'short', label: 'Short Answer', color: '#dc2626' },
  { value: 'long', label: 'Long Answer', color: '#2563eb' },
  { value: 'case_study', label: 'Case Study', color: '#0d9488' },
];

export const DEFAULT_QUICK_SECTIONS: QuickWorksheetSection[] = [
  { id: 'section-a', label: 'Section A: Multiple Choice', questionType: 'mcq', questionCount: 10, marksPerQuestion: 1 },
  { id: 'section-b', label: 'Section B: Very Short Answer', questionType: 'very_short', questionCount: 5, marksPerQuestion: 1 },
  { id: 'section-c', label: 'Section C: Short Answer', questionType: 'short', questionCount: 5, marksPerQuestion: 2 },
  { id: 'section-d', label: 'Section D: Long Answer', questionType: 'long', questionCount: 2, marksPerQuestion: 5 },
  { id: 'section-e', label: 'Section E: Case Study', questionType: 'case_study', questionCount: 1, marksPerQuestion: 5 },
];

/** Lighter Class 9 Science / Physics default. Teachers can still add Case Study. */
export const DEFAULT_PHYSICS_QUICK_SECTIONS: QuickWorksheetSection[] = [
  { id: 'section-a', label: 'Section A: Multiple Choice', questionType: 'mcq', questionCount: 8, marksPerQuestion: 1 },
  { id: 'section-b', label: 'Section B: Very Short Answer', questionType: 'very_short', questionCount: 4, marksPerQuestion: 1 },
  { id: 'section-c', label: 'Section C: Short Answer', questionType: 'short', questionCount: 4, marksPerQuestion: 2 },
  { id: 'section-d', label: 'Section D: Long Answer', questionType: 'long', questionCount: 2, marksPerQuestion: 5 },
];

export function defaultQuickSectionsForSubject(subject?: string | null): QuickWorksheetSection[] {
  const value = subject?.trim().toLowerCase() ?? '';
  if (value === 'science' || value === 'physics') {
    return cloneSections(DEFAULT_PHYSICS_QUICK_SECTIONS);
  }
  return cloneSections(DEFAULT_QUICK_SECTIONS);
}

export function summarizeQuickSections(sections: QuickWorksheetSection[]) {
  const itemCount = sections.reduce((sum, section) => sum + section.questionCount, 0);
  const totalPoints = sections.reduce(
    (sum, section) => sum + section.questionCount * section.marksPerQuestion,
    0,
  );
  return { sectionCount: sections.length, itemCount, totalPoints };
}

export function sectionColor(questionType: QuickSectionQuestionType) {
  return SECTION_TYPE_OPTIONS.find((option) => option.value === questionType)?.color ?? '#64748b';
}

export function nextSectionLabel(sections: QuickWorksheetSection[], questionType: QuickSectionQuestionType) {
  const letter = String.fromCharCode(65 + sections.length);
  const typeLabel = SECTION_TYPE_OPTIONS.find((option) => option.value === questionType)?.label ?? 'Questions';
  return `Section ${letter}: ${typeLabel}`;
}
