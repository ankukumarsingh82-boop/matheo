import { Module } from '@nestjs/common';
import { AiModule } from '../../infrastructure/ai/ai.module';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { EvidenceModule } from '../evidence/evidence.module';
import { LearningEventsModule } from '../learning-events/learning-events.module';
import { ConceptResolverService } from '../../common/curriculum/concept-resolver.service';
import { CorrectorCaptureService } from './corrector-capture.service';
import { MemoryRetrievalService } from './memory-retrieval.service';
import { GraphQueryService } from './graph-query.service';
import { MemorySummarizerService } from './memory-summarizer.service';
import { AnalyticsExportService } from './analytics-export.service';
import { MemoryController } from './memory.controller';

@Module({
  imports: [LearningEventsModule, EvidenceModule, AiModule, StorageModule],
  controllers: [MemoryController],
  providers: [
    CorrectorCaptureService,
    MemoryRetrievalService,
    GraphQueryService,
    MemorySummarizerService,
    AnalyticsExportService,
    ConceptResolverService,
  ],
  exports: [CorrectorCaptureService, MemoryRetrievalService, GraphQueryService],
})
export class MemoryModule {}
