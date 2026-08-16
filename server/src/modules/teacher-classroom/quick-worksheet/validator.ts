import type { QuickGeneratedWorksheet, QuickWorksheetRequest } from './types';
import { summarizeSections } from './section-expander';

export function validateQuickWorksheet(
  request: QuickWorksheetRequest,
  result: Pick<QuickGeneratedWorksheet, 'sections' | 'summary'>,
): QuickGeneratedWorksheet['validation'] {
  const warnings: string[] = [];
  const checks: Record<string, boolean> = {};
  const expected = summarizeSections(request.sections);

  checks.hasSections = request.sections.length > 0;
  checks.itemCountMatch = result.summary.itemCount === expected.itemCount;
  checks.pointsMatch = result.summary.totalPoints === expected.totalPoints;

  for (const section of request.sections) {
    const actual = result.sections.find((item) => item.id === section.id);
    if (!actual) {
      warnings.push(
        `${section.label.startsWith('Section ') ? section.label : `Section ${section.label}`} missing from output.`,
      );
      continue;
    }
    if (actual.questions.length < section.questionCount) {
      warnings.push(
        `${section.label}: only ${actual.questions.length}/${section.questionCount} questions filled.`,
      );
    }
  }

  const passed = checks.hasSections && result.summary.itemCount > 0;
  if (result.summary.itemCount === 0) {
    warnings.unshift('No questions could be filled from the question bank for the selected chapters and section types.');
  }
  return { passed, warnings, checks };
}
