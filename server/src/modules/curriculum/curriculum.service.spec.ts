import { CurriculumService } from './curriculum.service';
import { CurriculumRepository } from './curriculum.repository';

describe('CurriculumService', () => {
  it('derives subject availability from uploaded chapters', async () => {
    const repo = {
      findVisibleSubjects: jest.fn().mockResolvedValue([
        {
          id: 'math-id',
          slug: 'mathematics',
          name: 'Mathematics',
          description: 'Math lessons',
          color: '#2563eb',
          order: 1,
          _count: { chapters: 79 },
        },
        {
          id: 'physics-id',
          slug: 'physics',
          name: 'Physics',
          description: 'Physics lessons',
          color: '#7c3aed',
          order: 2,
          _count: { chapters: 0 },
        },
      ]),
    } as unknown as CurriculumRepository;
    const service = new CurriculumService(repo);

    await expect(service.subjects()).resolves.toEqual([
      expect.objectContaining({ slug: 'mathematics', chapterCount: 79, available: true }),
      expect.objectContaining({ slug: 'physics', chapterCount: 0, available: false }),
    ]);
  });
});
