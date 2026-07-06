import { Global, Module } from '@nestjs/common';
import { LearningEventsService } from './learning-events.service';

@Global()
@Module({
  providers: [LearningEventsService],
  exports: [LearningEventsService],
})
export class LearningEventsModule {}
