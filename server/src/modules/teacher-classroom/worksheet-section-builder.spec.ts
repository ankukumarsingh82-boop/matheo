import {
  buildPdfOrderWorksheetSections,
  buildWorksheetSectionsFromExtracted,
} from './worksheet-section-builder';

describe('worksheet-section-builder', () => {
  const interleaved = [
    { id: 'q1', body: 'MCQ one (A) a \\qquad (B) b', questionType: 'mcq', marks: 5 },
    { id: 'q2', body: 'Long body '.repeat(40), questionType: 'long_answer', marks: 5 },
    { id: 'q3', body: 'Short ask', questionType: 'short_answer', marks: 5 },
    { id: 'q4', body: 'MCQ two (A) a \\qquad (B) b', questionType: 'mcq', marks: 5 },
  ];

  it('type-buckets for quick-generate path', () => {
    const result = buildWorksheetSectionsFromExtracted(interleaved);
    expect(result.sections.map((s) => s.id)).toEqual(
      expect.arrayContaining(['section-a', 'section-c', 'section-d']),
    );
    expect(result.questions.find((q) => q.id === 'q2')?.sectionId).toBe('section-d');
  });

  it('keeps PDF extract order in a single mixed section', () => {
    const result = buildPdfOrderWorksheetSections(interleaved);
    expect(result.sections).toEqual([
      expect.objectContaining({
        id: 'section-pdf',
        label: 'Questions',
        questionType: 'mixed',
      }),
    ]);
    expect(result.questions.map((q) => q.id)).toEqual(['q1', 'q2', 'q3', 'q4']);
    expect(result.questions.every((q) => q.sectionId === 'section-pdf')).toBe(true);
    expect(result.questions[0].questionType).toBe('mcq');
    expect(result.questions[1].questionType).toBe('long');
  });
});
