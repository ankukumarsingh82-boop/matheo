import { Module } from '@nestjs/common';
import { MockExamsController } from './mock-exams.controller';
import { MockExamsService } from './mock-exams.service';
import { MockExamsRepository } from './mock-exams.repository';
import { AttemptsModule } from '../attempts/attempts.module';
import { GradingModule } from '../grading/grading.module';
import { RecommendationsModule } from '../recommendations/recommendations.module';

@Module({
  imports: [AttemptsModule, GradingModule, RecommendationsModule],
  controllers: [MockExamsController],
  providers: [MockExamsService, MockExamsRepository],
  exports: [MockExamsService],
})
export class MockExamsModule {}
