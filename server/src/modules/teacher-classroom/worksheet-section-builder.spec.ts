import { buildWorksheetSectionsFromExtracted, summarizeExtractedSections } from './worksheet-section-builder';

describe('worksheet-section-builder', () => {
  it('groups extracted questions into quick-style sections', () => {
    const result = buildWorksheetSectionsFromExtracted([
      { id: '1', body: 'MCQ one', questionType: 'mcq' },
      { id: '2', body: 'Short one', questionType: 'short_answer' },
    ]);

    expect(result.sections).toHaveLength(2);
    expect(result.sections[0].id).toBe('section-a');
    expect(result.sections[1].id).toBe('section-c');
    expect(result.questions[0].sectionId).toBe('section-a');
    expect(summarizeExtractedSections(result.sections, result.questions.length).itemCount).toBe(2);
  });
});
