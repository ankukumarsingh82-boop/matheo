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
}
