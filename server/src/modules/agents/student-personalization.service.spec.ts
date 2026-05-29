import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { StudentPersonalizationService } from './student-personalization.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { TutoringStateService } from '../tutoring-orchestrator/tutoring-state.service';

describe('StudentPersonalizationService', () => {
  const userFindUnique = jest.fn();
  const attemptFindMany = jest.fn();
  const weeklyFindFirst = jest.fn();
  const getState = jest.fn();

  let service: StudentPersonalizationService;

  beforeEach(async () => {
    userFindUnique.mockReset();
    attemptFindMany.mockReset();
    weeklyFindFirst.mockReset();
    getState.mockReset();

    const mod = await Test.createTestingModule({
      providers: [
        StudentPersonalizationService,
        {
          provide: PrismaService,
          useValue: {
            user: { findUnique: userFindUnique },
            attempt: { findMany: attemptFindMany },
            weeklyReport: { findFirst: weeklyFindFirst },
          },
        },
        {
          provide: TutoringStateService,
          useValue: { getState },
        },
      ],
    }).compile();

    service = mod.get(StudentPersonalizationService);
  });

  it('returns schema v1 shape for a known user', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    userFindUnique.mockResolvedValue({
      id: userId,
      gradeLevel: 'CLASS_11',
      studyGoal: 'JEE',
    });
    getState.mockResolvedValue({
      orchestratorEnabled: true,
      abBucket: 'orchestrator',
      tactic: 'HINT',
      perspective: '단계별',
      maxHintLevel: 2,
      reason: 'test reason',
      weakConcepts: [
        {
          conceptId: 'c1',
          code: 'chain_rule',
          name: 'Chain Rule',
          masteryScore: 42,
          pLearned: null,
        },
      ],
      activeErrorPatterns: [
        {
          id: 'ep1',
          errorCode: 'SIGN',
          conceptId: 'c1',
          status: 'ACTIVE',
          frequency: 2,
          recentFrequency: 1,
          severity: 'medium',
        },
      ],
      zpdChapterCode: 'chain_rule',
      zpdConceptName: 'Chain Rule',
      repairContent: null,
      catalogSize: 100,
      reviewQueue: [],
    });
    attemptFindMany.mockResolvedValue([
      { isCorrect: false, durationSec: 90, hintUsed: true },
    ]);
    weeklyFindFirst.mockResolvedValue({
      studentSummary: 'Focus on algebra this week.',
      mentorMessage: null,
    });

    const result = await service.buildFull(userId, { lang: 'en' });

    expect(result.schemaVersion).toBe('1.0');
    expect(result.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(result.core.userId).toBe(userId);
    expect(result.core.curriculum).toBe('JEE');
    expect(result.core.orchestratorTactic).toBe('HINT');
    expect(result.core.weakConcepts).toHaveLength(1);
    expect(result.core.activeErrorCodes).toEqual(['SIGN']);
    expect(result.extended.zpdConceptName).toBe('Chain Rule');
    expect(result.hintsForAgent.doNotRevealAnswers).toBe(true);
    expect(result.hintsForAgent.suggestedSystemInstructions.length).toBeGreaterThan(0);
  });

  it('throws 404 when user is missing', async () => {
    userFindUnique.mockResolvedValue(null);
    await expect(
      service.buildFull('00000000-0000-4000-8000-000000000000'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
