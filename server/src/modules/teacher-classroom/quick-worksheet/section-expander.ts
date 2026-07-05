import type { PlannerSlot, QuickWorksheetRequest, WorksheetSectionSpec } from './types';

export function expandSectionsToSlots(request: QuickWorksheetRequest): PlannerSlot[] {
  const slots: PlannerSlot[] = [];
  let globalIndex = 0;
  for (const section of request.sections) {
    for (let i = 0; i < section.questionCount; i += 1) {
      slots.push({
        slotId: `${section.id}-${i}`,
        sectionId: section.id,
        sectionLabel: section.label,
        sectionQuestionType: section.questionType,
        marksPerQuestion: section.marksPerQuestion,
        documentId: '',
        chapterNumber: 0,
        concept: '',
        targetDifficulty: 'MEDIUM',
        slotIndex: globalIndex,
      });
      globalIndex += 1;
    }
  }
  return slots;
}

export function summarizeSections(sections: WorksheetSectionSpec[]) {
  const itemCount = sections.reduce((sum, section) => sum + section.questionCount, 0);
  const totalPoints = sections.reduce(
    (sum, section) => sum + section.questionCount * section.marksPerQuestion,
    0,
  );
  return { sectionCount: sections.length, itemCount, totalPoints };
}
