import { Injectable, Logger } from '@nestjs/common';
import { FocusOnMistakesStrategy } from './strategies/focus-on-mistakes.strategy';
import { ReinforceWeaknessStrategy } from './strategies/reinforce-weakness.strategy';
import { MaintainStrengthStrategy } from './strategies/maintain-strength.strategy';
import { Lang } from '../../common/i18n/current-lang.decorator';
import { StudyBalanceService } from './services/study-balance.service';
import {
  AdaptivePlan,
  generateAdaptivePlan,
} from '../../infrastructure/ai/langchain/chains/adaptive-recommendation.chain';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { Difficulty } from '../../common/enums/difficulty.enum';
import { examDifficultyDistribution } from '../../common/utils/difficulty-matcher.util';

type MockExamKind = 'mini' | 'wrong-redo' | 'real';

interface RecommendedProblem {
  id: string;
  source: string;
  difficulty: string;
}

@Injectable()
export class RecommendationEngineService {
  private readonly logger = new Logger(RecommendationEngineService.name);

  constructor(
    private readonly focus: FocusOnMistakesStrategy,
    private readonly reinforce: ReinforceWeaknessStrategy,
    private readonly maintain: MaintainStrengthStrategy,
    private readonly balance: StudyBalanceService,
    private readonly prisma: PrismaService,
  ) {}

  balanceAnalysis(userId: string, lang: Lang = 'en') {
    return this.balance.analyze(userId, lang);
  }

  async adaptivePlan(
    userId: string,
    lang: Lang = 'en',
    availableMinutes = 45,
  ): Promise<AdaptivePlan | { fallback: true; cards: any[] }> {
    const balance = await this.balance.analyze(userId, lang);
    const weakUnits = balance.perUnit
      .filter((unit) => unit.samples >= 3)
      .sort((left, right) => left.score - right.score)
      .slice(0, 5)
      .map((unit) => ({
        name: unit.unitName,
        score: unit.score,
        studyTimeMin: unit.studyTimeMin,
      }));

    if (weakUnits.length === 0) {
      return { fallback: true, cards: await this.today(userId, lang) };
    }

    try {
      return await generateAdaptivePlan({
        lang,
        weakUnits,
        balance: {
          gini: balance.gini,
          underStudied: balance.underStudied.map((unit) => ({
            unitName: unit.unitName,
            score: unit.score,
            studyTimeMin: unit.studyTimeMin,
          })),
          lowEfficiency: balance.lowEfficiency.map((unit) => ({
            unitName: unit.unitName,
            score: unit.score,
            studyTimeMin: unit.studyTimeMin,
          })),
        },
        availableMinutes,
      });
    } catch (error) {
      this.logger.warn(`adaptive chain failed, using fallback: ${(error as Error).message}`);
      return { fallback: true, cards: await this.today(userId, lang) };
    }
  }

  async today(userId: string, lang: Lang = 'ko') {
    const excludedUnitIds: string[] = [];
    const cards: any[] = [];

    const [first, masteries] = await Promise.all([
      this.focus.recommend(userId, lang),
      this.prisma.masterySnapshot.findMany({
        where: { userId },
        select: {
          score: true,
          unitId: true,
          unit: { select: { name: true } },
        },
        orderBy: { score: 'asc' },
      }),
    ]);

    if (first) {
      cards.push(first);
      if (first.unitId) excludedUnitIds.push(first.unitId);
    }

    const second = this.reinforce.recommendFromMasteries(masteries, excludedUnitIds, lang);
    if (second) {
      cards.push(second);
      if (second.unitId) excludedUnitIds.push(second.unitId);
    }

    const third = this.maintain.recommendFromMasteries(masteries, excludedUnitIds, lang);
    if (third) cards.push(third);

    return cards;
  }

  async composeRecommendedMockExam(userId: string) {
    const masteries = await this.prisma.masterySnapshot.findMany({
      where: { userId },
      include: { unit: true },
    });

    if (masteries.length === 0) {
      return this.fallbackAnyLinkedProblems(10);
    }

    const target = 20;
    const weights = masteries.map((mastery) => ({
      unitId: mastery.unitId,
      score: mastery.score,
      weight: Math.max(5, 100 - mastery.score),
    }));
    const totalWeight = weights.reduce((sum, item) => sum + item.weight, 0);
    const problems: RecommendedProblem[] = [];

    for (const mastery of weights) {
      const allocation = Math.max(1, Math.round((mastery.weight / totalWeight) * target));
      const distribution = examDifficultyDistribution(mastery.score);

      for (const [difficulty, ratio] of Object.entries(distribution) as [Difficulty, number][]) {
        const take = Math.round(allocation * ratio);
        if (take <= 0) continue;

        const matches = await this.prisma.problem.findMany({
          where: { unitId: mastery.unitId, difficulty: difficulty as any },
          take,
          orderBy: { createdAt: 'desc' },
        });

        problems.push(
          ...matches.map((problem) => ({
            id: problem.id,
            source: problem.source,
            difficulty: problem.difficulty,
          })),
        );
      }
    }

    if (problems.length === 0) {
      return this.fallbackAnyLinkedProblems(10);
    }

    return { problems: problems.slice(0, target) };
  }

  async composeTypedMockExam(userId: string, kind: MockExamKind) {
    if (kind === 'wrong-redo') {
      const due = await this.prisma.wrongNote.findMany({
        where: {
          userId,
          status: { not: 'MASTERED' },
          OR: [{ nextReviewAt: null }, { nextReviewAt: { lte: new Date() } }],
        },
        orderBy: [{ nextReviewAt: { sort: 'asc', nulls: 'first' } }, { occurrences: 'desc' }],
        take: 20,
        select: { problemId: true },
      });
      const problemIds = due.map((note) => note.problemId);

      if (problemIds.length === 0) {
        return {
          kind,
          fallbackReason: 'no-wrong-notes' as const,
          ...(await this.fallbackAnyLinkedProblems(5)),
        };
      }

      const problems = await this.prisma.problem.findMany({
        where: { id: { in: problemIds } },
      });

      return {
        kind,
        problems: problems.map((problem) => ({
          id: problem.id,
          source: problem.source,
          difficulty: problem.difficulty,
        })),
      };
    }

    if (kind === 'mini') {
      const weakest = await this.prisma.masterySnapshot.findFirst({
        where: { userId },
        orderBy: { score: 'asc' },
      });

      if (!weakest) {
        return { kind, ...(await this.fallbackAnyLinkedProblems(5)) };
      }

      const distribution = examDifficultyDistribution(weakest.score);
      const problems: RecommendedProblem[] = [];

      for (const [difficulty, ratio] of Object.entries(distribution) as [Difficulty, number][]) {
        const take = Math.round(10 * ratio);
        if (take <= 0) continue;

        const matches = await this.prisma.problem.findMany({
          where: { unitId: weakest.unitId, difficulty: difficulty as any },
          take,
        });

        problems.push(
          ...matches.map((problem) => ({
            id: problem.id,
            source: problem.source,
            difficulty: problem.difficulty,
          })),
        );
      }

      if (problems.length > 0) {
        return { kind, problems };
      }

      const fallbackUnitProblems = await this.prisma.problem.findMany({
        where: { unitId: weakest.unitId },
        take: 10,
      });

      if (fallbackUnitProblems.length > 0) {
        return {
          kind,
          problems: fallbackUnitProblems.map((problem) => ({
            id: problem.id,
            source: problem.source,
            difficulty: problem.difficulty,
          })),
        };
      }

      return { kind, ...(await this.fallbackAnyLinkedProblems(5)) };
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { gradeLevel: true },
    });
    const ncertClass = GRADE_TO_NCERT[user?.gradeLevel ?? ''];

    if (ncertClass) {
      const lessons = await this.prisma.conceptLesson.findMany({
        where: { ncertClass: ncertClass as any },
        select: { id: true },
      });
      const lessonIds = lessons.map((lesson) => lesson.id);

      if (lessonIds.length > 0) {
        const pool = await this.prisma.problem.findMany({
          where: {
            conceptLessonId: { in: lessonIds },
            steps: { some: { stepIndex: 1 } },
          },
          orderBy: { source: 'asc' },
        });

        if (pool.length > 0) {
          const shuffled = [...pool];
          for (let index = shuffled.length - 1; index > 0; index--) {
            const swapIndex = Math.floor(Math.random() * (index + 1));
            [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
          }

          return {
            kind,
            problems: shuffled.slice(0, 10).map((problem) => ({
              id: problem.id,
              source: problem.source,
              difficulty: problem.difficulty,
            })),
          };
        }
      }
    }

    return {
      kind,
      fallbackReason: 'no-grade-problems' as const,
      ...(await this.fallbackAnyLinkedProblems(10)),
    };
  }

  private async fallbackAnyLinkedProblems(limit: number) {
    const problems = await this.prisma.problem.findMany({
      where: {
        conceptLessonId: { not: null },
        steps: { some: { stepIndex: 1 } },
      },
      take: limit,
      orderBy: { createdAt: 'desc' },
    });

    return {
      problems: problems.map((problem) => ({
        id: problem.id,
        source: problem.source,
        difficulty: problem.difficulty,
      })),
    };
  }
}

const GRADE_TO_NCERT: Record<string, string> = {
  CLASS_7: 'CLASS_7',
  CLASS_8: 'CLASS_8',
  CLASS_9: 'CLASS_9',
  CLASS_10: 'CLASS_10',
  CLASS_11: 'CLASS_11',
  CLASS_12: 'CLASS_12',
};
