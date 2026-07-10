import { Module, forwardRef } from '@nestjs/common';
import { AttemptsController } from './attempts.controller';
import { AttemptsService } from './attempts.service';
import { AttemptsRepository } from './attempts.repository';
import { RecommendationsModule } from '../recommendations/recommendations.module';
import { GradingModule } from '../grading/grading.module';
import { MemoryModule } from '../memory/memory.module';

@Module({
  imports: [forwardRef(() => RecommendationsModule), GradingModule, MemoryModule],
  controllers: [AttemptsController],
  providers: [AttemptsService, AttemptsRepository],
  exports: [AttemptsService, AttemptsRepository],
})
export class AttemptsModule {}
