import { sectionTotalMarks } from './section-builder';
import type { WorksheetDocument } from './worksheet-document';

export function worksheetTotalMarks(doc: WorksheetDocument): number {
  return doc.sections.reduce((sum, s) => sum + sectionTotalMarks(s), 0);
}

export function worksheetQuestionCount(doc: WorksheetDocument): number {
  return doc.sections.reduce((sum, s) => sum + s.questions.length, 0);
}
