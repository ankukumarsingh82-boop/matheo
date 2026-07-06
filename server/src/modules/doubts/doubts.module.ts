import { Module } from '@nestjs/common';
import { AiModule } from '../../infrastructure/ai/ai.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { LearningEventsModule } from '../learning-events/learning-events.module';
import { DoubtsService } from './doubts.service';
import { DoubtsController } from './doubts.controller';

@Module({
  imports: [LearningEventsModule, EvidenceModule, AiModule],
  controllers: [DoubtsController],
  providers: [DoubtsService],
  exports: [DoubtsService],
})
export class DoubtsModule {}
