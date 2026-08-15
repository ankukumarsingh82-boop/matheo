import { Module } from '@nestjs/common';
import { AiModule } from '../../infrastructure/ai/ai.module';
import { CognitiveController } from './cognitive.controller';
import { CognitiveProfileService } from './cognitive-profile.service';
import { OntologyBucketUpdaterService } from './ontology-bucket-updater.service';
import { OntologyCatalogService } from './ontology-catalog.service';
import { OntologyChapterResolverService } from './ontology-chapter-resolver.service';
import { OntologyEvidencePipelineService } from './ontology-evidence-pipeline.service';
import { OntologyGraphGapService } from './ontology-graph-gap.service';
import { OntologyTaggerService } from './ontology-tagger.service';

@Module({
  imports: [AiModule],
  controllers: [CognitiveController],
  providers: [
    OntologyCatalogService,
    OntologyChapterResolverService,
    OntologyTaggerService,
    OntologyGraphGapService,
    OntologyBucketUpdaterService,
    OntologyEvidencePipelineService,
    CognitiveProfileService,
  ],
  exports: [OntologyEvidencePipelineService, CognitiveProfileService, OntologyCatalogService],
})
export class CognitiveModule {}
