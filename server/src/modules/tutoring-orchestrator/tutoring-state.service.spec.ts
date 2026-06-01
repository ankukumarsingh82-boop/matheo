import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { TutoringStateService } from './tutoring-state.service';

describe('TutoringStateService', () => {
  const masteryFindMany = jest.fn();
  const errorPatternFindMany = jest.fn();
  const wrongNoteFindMany = jest.fn();
  const problemCount = jest.fn();
  const attemptFindMany = jest.fn();
  const problemFindUnique = jest.fn();

  const makeService = (orchestratorEnabled: boolean) => {
    const prisma = {
      masteryTrajectory: { findMany: masteryFindMany },
      errorPatternProfile: { findMany: errorPatternFindMany },
      wrongNote: { findMany: wrongNoteFindMany },
      problem: { count: problemCount, findUnique: problemFindUnique },
      attempt: { findMany: attemptFindMany },
    } as unknown as PrismaService;
    const config = {
      get: jest.fn((key: string) =>
        key === 'agents.orchestratorEnabled' ? orchestratorEnabled : undefined,
      ),
    } as unknown as ConfigService;

    return new TutoringStateService(prisma, config);
  };

  beforeEach(() => {
    masteryFindMany.mockResolvedValue([
      {
        conceptId: 'c1',
        masteryScore: 30,
        concept: { id: 'c1', code: 'ALG_LINEAR', name: 'Linear equations' },
      },
    ]);
    errorPatternFindMany.mockResolvedValue([
      {
        id: 'ep1',
        errorCode: 'SIGN',
        conceptId: 'c1',
        status: 'ACTIVE',
        frequency: 4,
        recentFrequency: 3,
        severity: 'HIGH',
      },
    ]);
    wrongNoteFindMany.mockResolvedValue([]);
    problemCount.mockResolvedValue(12);
    attemptFindMany.mockResolvedValue([{ isCorrect: false, hintUsed: true, durationSec: 42 }]);
    problemFindUnique.mockResolvedValue(null);
  });

  it('uses a neutral tactic when orchestrator policy selection is disabled', async () => {
    const service = makeService(false);

    const state = await service.getState('user-1', { sessionId: 'session-1' });

    expect(state.orchestratorEnabled).toBe(false);
    expect(state.tactic).toBe('HINT');
    expect(state.maxHintLevel).toBe(2);
    expect(state.reason).toBe('Orchestrator disabled; using default guided hint path.');
    expect(state.repairContent).toBeNull();
  });

  it('returns recent attempts with duration from the state query', async () => {
    const service = makeService(true);

    const state = await service.getState('user-1', { sessionId: 'session-1' });

    expect(attemptFindMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', sessionId: 'session-1' },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { isCorrect: true, hintUsed: true, durationSec: true },
    });
    expect(state.recentAttempts).toEqual([{ isCorrect: false, hintUsed: true, durationSec: 42 }]);
  });
});
