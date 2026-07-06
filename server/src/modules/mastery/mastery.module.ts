import { Module } from '@nestjs/common';
import { EvidenceModule } from '../evidence/evidence.module';
import { MasteryController } from './mastery.controller';
import { MasteryService } from './mastery.service';
import { MasteryRepository } from './mastery.repository';
import { MasteryAttemptListener } from './listeners/attempt-completed.listener';
import { MasteryTrajectoryService } from './mastery-trajectory.service';
import { ErrorPatternService } from './error-pattern.service';
import { MasteryTrajectoryListener } from './listeners/mastery-trajectory.listener';

@Module({
  imports: [EvidenceModule],
  controllers: [MasteryController],
  providers: [
    MasteryService,
    MasteryRepository,
    MasteryAttemptListener,
    MasteryTrajectoryService,
    ErrorPatternService,
    MasteryTrajectoryListener,
  ],
  exports: [MasteryService, MasteryTrajectoryService, ErrorPatternService],
})
export class MasteryModule {}
