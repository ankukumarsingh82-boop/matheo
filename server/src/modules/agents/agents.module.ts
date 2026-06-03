import { Module } from '@nestjs/common';
import { AgentsToolsController } from './agents-tools.controller';
import { StudentPersonalizationService } from './student-personalization.service';
import { TutoringOrchestratorModule } from '../tutoring-orchestrator/tutoring-orchestrator.module';

@Module({
  imports: [TutoringOrchestratorModule],
  controllers: [AgentsToolsController],
  providers: [StudentPersonalizationService],
  exports: [StudentPersonalizationService],
})
export class AgentsModule {}
