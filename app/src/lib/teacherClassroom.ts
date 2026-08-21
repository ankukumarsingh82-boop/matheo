import type { TeacherClassRow } from './queries';

const gradeLabels: Record<string, string> = {
  CLASS_6: 'Class 6',
  CLASS_7: 'Class 7',
  CLASS_8: 'Class 8',
  CLASS_9: 'Class 9',
  CLASS_10: 'Class 10',
  CLASS_11: 'Class 11',
  CLASS_12: 'Class 12',
};

const subjectLabels: Record<string, string> = {
  math: 'Mathematics',
  mathematics: 'Mathematics',
};

type ClassIdentityInput = Pick<
  TeacherClassRow,
  'name' | 'subject' | 'gradeLevel' | 'section' | 'currentChapter' | 'currentTopic' | 'syllabusProgress'
>;

export function formatGradeLabel(value: string | null | undefined) {
  if (!value) return 'Mixed grade';
  return gradeLabels[value] ?? value.replace('CLASS_', 'Class ');
}

export function formatSubjectLabel(value: string | null | undefined) {
  if (!value) return 'Mathematics';
  return subjectLabels[value.toLowerCase()] ?? value;
}

export function formatClassTeacherName(teacher: { name?: string | null } | null | undefined) {
  const name = teacher?.name?.trim();
  return name || 'Teacher to be assigned';
}

export function buildTeacherClassName(classRoom: Pick<TeacherClassRow, 'gradeLevel' | 'section' | 'name'>) {
  const grade = classRoom.gradeLevel ? formatGradeLabel(classRoom.gradeLevel) : null;
  const section = classRoom.section?.trim();
  if (grade && section) return `${grade}${section}`;
  if (grade) return grade;
  return extractLegacyClassName(classRoom.name) ?? classRoom.name;
}

export function deriveClassIdentity(classRoom: ClassIdentityInput) {
  const className = buildTeacherClassName(classRoom);
  const currentChapter = classRoom.currentChapter?.trim() || extractLegacyChapter(classRoom.name) || 'No chapter set';
  const currentTopic = classRoom.currentTopic?.trim() || currentChapter;
  const chapterProgress = normalizeProgress(classRoom.syllabusProgress);

  return {
    className,
    subjectLabel: formatSubjectLabel(classRoom.subject),
    currentChapter,
    currentTopic,
    chapterProgress,
  };
}

function normalizeProgress(value: number | null | undefined) {
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function extractLegacyClassName(name: string) {
  const match = name.match(/^(Class\s+\d{1,2}[A-Z]?|\d{1,2}[A-Z]?)(?:\s+.+)?$/i);
  return match?.[1] ?? null;
}

function extractLegacyChapter(name: string) {
  const match = name.match(/^(?:Class\s+\d{1,2}[A-Z]?|\d{1,2}[A-Z]?)\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}
