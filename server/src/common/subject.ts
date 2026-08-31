export const CANONICAL_SUBJECTS = ['math', 'science', 'physics'] as const;
export type CanonicalSubject = (typeof CANONICAL_SUBJECTS)[number];

const SUBJECT_LABELS: Record<CanonicalSubject, string> = {
  math: 'Mathematics',
  science: 'Science',
  physics: 'Physics',
};

const KB_SUBJECTS: Record<CanonicalSubject, string> = {
  math: 'Mathematics',
  science: 'Science',
  physics: 'Physics',
};

export function normalizeSubject(value: string | null | undefined): CanonicalSubject | null {
  const lower = value?.trim().toLowerCase();
  if (!lower) return null;
  if (lower === 'math' || lower === 'maths' || lower === 'mathematics') return 'math';
  if (lower === 'science') return 'science';
  if (lower === 'physics') return 'physics';
  return null;
}

export function canonicalSubject(value: string | null | undefined): CanonicalSubject {
  return normalizeSubject(value) ?? 'math';
}

export function subjectLabel(value: string | null | undefined): string {
  const canonical = normalizeSubject(value);
  if (canonical) return SUBJECT_LABELS[canonical];
  if (!value?.trim()) return SUBJECT_LABELS.math;
  return value.trim();
}

export function kbSubject(value: string | null | undefined): string {
  return KB_SUBJECTS[canonicalSubject(value)];
}

/** Prompt pack the corrector should use. Science classes upload Physics papers. */
export type CorrectorSubject = 'math' | 'physics';

export function correctorSubject(value: string | null | undefined): CorrectorSubject {
  const canonical = normalizeSubject(value);
  if (canonical === 'science' || canonical === 'physics') return 'physics';
  return 'math';
}

export function gradeNumberFromLevel(gradeLevel: string | number | null | undefined): number | null {
  if (typeof gradeLevel === 'number' && Number.isFinite(gradeLevel)) return gradeLevel;
  const match = String(gradeLevel ?? '').match(/(\d{1,2})/);
  return match ? Number(match[1]) : null;
}

export function subjectsForGrade(gradeLevel: string | number | null | undefined): CanonicalSubject[] {
  const grade = gradeNumberFromLevel(gradeLevel);
  if (grade != null && grade <= 10) return ['math', 'science'];
  if (grade != null && grade >= 11) return ['math', 'physics'];
  return ['math'];
}

export function isSubjectAllowedForGrade(
  subject: string | null | undefined,
  gradeLevel: string | number | null | undefined,
): boolean {
  const canonical = normalizeSubject(subject);
  if (!canonical) return false;
  return subjectsForGrade(gradeLevel).includes(canonical);
}

export function assertSubjectForGrade(
  subject: string | null | undefined,
  gradeLevel: string | number | null | undefined,
): CanonicalSubject {
  const omitted = subject == null || !String(subject).trim();
  const canonical = omitted ? 'math' : normalizeSubject(subject);
  if (!canonical) {
    throw new Error('Subject must be Maths, Science, or Physics.');
  }
  if (!subjectsForGrade(gradeLevel).includes(canonical)) {
    if (canonical === 'physics') {
      throw new Error('Physics is only available for Class 11 and Class 12.');
    }
    if (canonical === 'science') {
      throw new Error('Science is only available for Class 10 and below.');
    }
    throw new Error('This subject is not available for the selected class.');
  }
  return canonical;
}
