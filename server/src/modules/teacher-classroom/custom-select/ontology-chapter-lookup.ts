import type { KbConceptOption, OntologyConceptNameRow } from './concept-labels';

export function parseCurriculumGrade(classLevel?: string | null): number | null {
  const raw = (classLevel ?? '').trim().toUpperCase();
  if (!raw) return null;
  const stripped = raw.replace(/^CLASS[_-\s]*/i, '').replace(/^0+/, '');
  const grade = Number.parseInt(stripped, 10);
  if (!Number.isFinite(grade) || grade < 1 || grade > 12) return null;
  return grade;
}

export function parseOntologySubject(subject?: string | null): 'math' | 'physics' | null {
  const value = (subject ?? '').trim().toLowerCase();
  if (['mathematics', 'maths', 'math'].includes(value)) return 'math';
  if (['science', 'physics'].includes(value)) return 'physics';
  return null;
}

export function parseBookChapterNumber(input: {
  chapterNumber?: string | number | null;
  canonicalChapterId?: string | null;
}): number | null {
  if (input.chapterNumber != null && input.chapterNumber !== '') {
    const parsed = Number(input.chapterNumber);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const id = (input.canonicalChapterId ?? '').trim();
  const match = id.match(/[_-](\d+)$/);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function chapterCodeBookNumber(chapterCode: string): number | null {
  const match = chapterCode.trim().match(/-CH(\d+)/i);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function pickOntologyChapterCode(
  chapters: Array<{ chapterCode: string }>,
  bookChapterNumber: number,
): string | null {
  const match = chapters.find((chapter) => chapterCodeBookNumber(chapter.chapterCode) === bookChapterNumber);
  return match?.chapterCode ?? null;
}

const CLASS_9_MATH_CHAPTER_CODES: Record<number, string> = {
  1: 'C9-CH01-COORDINATE-GEOM',
  2: 'C9-CH02-LINEAR-POLYNOMIALS',
  3: 'C9-CH03-NUMBER-SYSTEMS',
  4: 'C9-CH04-ALG-IDENTITIES',
  5: 'C9-CH05-CIRCLES',
  6: 'C9-CH06-MEASURING-SPACE',
  7: 'C9-CH07-PROBABILITY',
  8: 'C9-CH08-SEQUENCES',
};

export function catalogMathChapterCode(grade: number, bookChapterNumber: number): string | null {
  if (grade === 9) return CLASS_9_MATH_CHAPTER_CODES[bookChapterNumber] ?? null;
  return null;
}

export function ontologyConceptsToOptions(rows: OntologyConceptNameRow[]): KbConceptOption[] {
  const items = rows.flatMap((row) => {
    const name = row.conceptName.trim();
    const conceptCode = row.conceptCode.trim();
    const conceptId = row.conceptId.trim();
    if (!name || (!conceptCode && !conceptId)) return [];
    const codes = [...new Set([conceptCode, conceptId].filter(Boolean))];
    return [{
      code: conceptCode || conceptId,
      name,
      codes,
    }];
  });
  items.sort((left, right) => {
    const byName = left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
    return byName !== 0 ? byName : left.code.localeCompare(right.code);
  });
  return items;
}
