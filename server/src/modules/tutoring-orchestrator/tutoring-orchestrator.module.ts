import { Module } from '@nestjs/common';
import { TutoringStateService } from './tutoring-state.service';

@Module({
  providers: [TutoringStateService],
  exports: [TutoringStateService],
})
export class TutoringOrchestratorModule {}
