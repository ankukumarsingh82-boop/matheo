import { OntologyChapterResolverService } from './ontology-chapter-resolver.service';

describe('OntologyChapterResolverService', () => {
  const chapters = [
    {
      chapterCode: 'C6-CH01-PATTERNS',
      titleEn: 'Patterns in Mathematics',
      grade: 6,
    },
    {
      chapterCode: 'C6-CH04-LINES',
      titleEn: 'Lines and Angles',
      grade: 6,
    },
  ];

  it('returns unresolved when class curriculum is empty', async () => {
    const llm = { isReady: () => false, generate: jest.fn() };
    const svc = new OntologyChapterResolverService(llm as never);
    const result = await svc.resolve({
      questionPrompt: 'Find the next term',
      chapters: [],
    });
    expect(result.chapterCode).toBeNull();
    expect(result.reasonCode).toBe('UNKNOWN_CHAPTER_NO_CLASS_CURRICULUM');
  });

  it('uses title heuristic when LLM is not ready', async () => {
    const llm = { isReady: () => false, generate: jest.fn() };
    const svc = new OntologyChapterResolverService(llm as never);
    const result = await svc.resolve({
      questionPrompt: 'Draw lines and measure the angles in the figure',
      markingSummary: 'angle naming error',
      chapters,
    });
    expect(result.chapterCode).toBe('C6-CH04-LINES');
    expect(result.usedLlm).toBe(false);
  });

  it('accepts LLM chapterCode from the closed class list', async () => {
    const llm = {
      isReady: () => true,
      generate: jest.fn().mockResolvedValue({
        text: JSON.stringify({
          chapterCode: 'C6-CH01-PATTERNS',
          confidence: 0.92,
          rationale: 'pattern sequence',
        }),
      }),
    };
    const svc = new OntologyChapterResolverService(llm as never);
    const result = await svc.resolve({
      questionPrompt: 'What comes next in the shape pattern?',
      chapters,
    });
    expect(result.chapterCode).toBe('C6-CH01-PATTERNS');
    expect(result.usedLlm).toBe(true);
    expect(result.reasonCode).toBe('CHAPTER_LLM');
  });
});
