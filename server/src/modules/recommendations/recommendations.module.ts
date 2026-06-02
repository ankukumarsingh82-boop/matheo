import { Module } from '@nestjs/common';
import { RecommendationsController } from './recommendations.controller';
import { RecommendationEngineService } from './recommendation-engine.service';
import { FocusOnMistakesStrategy } from './strategies/focus-on-mistakes.strategy';
import { ReinforceWeaknessStrategy } from './strategies/reinforce-weakness.strategy';
import { MaintainStrengthStrategy } from './strategies/maintain-strength.strategy';
import { StudyBalanceService } from './services/study-balance.service';
import { AdaptiveNextProblemService } from './services/adaptive-next-problem.service';
import { SimilarProblemService } from './services/similar-problem.service';
import { ReviewScheduleService } from './services/review-schedule.service';
import { RecommendationMetricsService } from './services/recommendation-metrics.service';
import { WrongNotesModule } from '../wrong-notes/wrong-notes.module';

@Module({
  imports: [WrongNotesModule],
  controllers: [RecommendationsController],
  providers: [
    RecommendationEngineService,
    FocusOnMistakesStrategy,
    ReinforceWeaknessStrategy,
    MaintainStrengthStrategy,
    StudyBalanceService,
    AdaptiveNextProblemService,
    SimilarProblemService,
    ReviewScheduleService,
    RecommendationMetricsService,
  ],
  exports: [
    RecommendationEngineService,
    StudyBalanceService,
    AdaptiveNextProblemService,
    SimilarProblemService,
    ReviewScheduleService,
    RecommendationMetricsService,
  ],
})
export class RecommendationsModule {}
