import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { BullQueueModule } from '../../infrastructure/bull/bull-queue.module';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { MemoryModule } from '../memory/memory.module';
import { CorrectorService, ASSIGNMENT_GRADING_QUEUE } from './corrector.service';
import { AssignmentGradingQueueService } from './assignment-grading-queue.service';
import { AssignmentGradingProcessor } from './assignment-grading.processor';
import { AssignmentGradingService } from './assignment-grading.service';
import { AssignmentGradingRecoveryService } from './assignment-grading-recovery.service';
import { HinglishFeedbackService } from './hinglish-feedback.service';
import { SarvamChatClient } from './sarvam-chat.client';

const useInlineGrading =
  process.env.INLINE_ASSIGNMENT_GRADING === 'true' || process.env.REDIS_MOCK === 'true';

@Module({
  imports: [
    StorageModule,
    MemoryModule,
    ...(useInlineGrading
      ? []
      : [BullQueueModule, BullModule.registerQueue({ name: ASSIGNMENT_GRADING_QUEUE })]),
  ],
  providers: [
    CorrectorService,
    AssignmentGradingQueueService,
    AssignmentGradingService,
    AssignmentGradingRecoveryService,
    SarvamChatClient,
    HinglishFeedbackService,
    ...(useInlineGrading ? [] : [AssignmentGradingProcessor]),
  ],
  exports: [AssignmentGradingQueueService, AssignmentGradingService, CorrectorService, HinglishFeedbackService],
})
export class AssignmentGradingModule {}
