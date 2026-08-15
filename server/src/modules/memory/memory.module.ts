import { Module } from '@nestjs/common';
import { AiModule } from '../../infrastructure/ai/ai.module';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { LearningEventsModule } from '../learning-events/learning-events.module';
import { CognitiveModule } from '../cognitive/cognitive.module';
import { ConceptResolverService } from '../../common/curriculum/concept-resolver.service';
import { CorrectorCaptureService } from './corrector-capture.service';
import { MemoryRetrievalService } from './memory-retrieval.service';
import { GraphQueryService } from './graph-query.service';
import { MemorySummarizerService } from './memory-summarizer.service';
import { AnalyticsExportService } from './analytics-export.service';
import { MemoryController } from './memory.controller';
import { LearningCaptureOrchestrator } from './learning-capture.orchestrator';
import { StudentMemoryChunkService } from './student-memory-chunk.service';
import { AttemptCaptureService } from './attempt-capture.service';
import { HomeworkCaptureService } from './homework-capture.service';
import { ConsolidationJobAService } from './consolidation/consolidation-job-a.service';
import { ConsolidationJobBService } from './consolidation/consolidation-job-b.service';
import { ConsolidationSchedulerService } from './consolidation/consolidation-scheduler.service';
import { Tier2NarrativeService } from './consolidation/tier2-narrative.service';
import { PersonalizationContextService } from './consolidation/personalization-context.service';
import { WorkingMemoryJobAService } from './working-memory/working-memory-job-a.service';

@Module({
  imports: [LearningEventsModule, EvidenceModule, AiModule, StorageModule, CognitiveModule],
  controllers: [MemoryController],
  providers: [
    LearningCaptureOrchestrator,
    StudentMemoryChunkService,
    AttemptCaptureService,
    HomeworkCaptureService,
    CorrectorCaptureService,
    MemoryRetrievalService,
    GraphQueryService,
    MemorySummarizerService,
    AnalyticsExportService,
    ConceptResolverService,
    ConsolidationJobAService,
    ConsolidationJobBService,
    ConsolidationSchedulerService,
    Tier2NarrativeService,
    PersonalizationContextService,
    WorkingMemoryJobAService,
  ],
  exports: [
    LearningCaptureOrchestrator,
    AttemptCaptureService,
    HomeworkCaptureService,
    CorrectorCaptureService,
    MemoryRetrievalService,
    GraphQueryService,
    StudentMemoryChunkService,
    ConsolidationJobAService,
    ConsolidationJobBService,
    PersonalizationContextService,
    WorkingMemoryJobAService,
  ],
})
export class MemoryModule {}
