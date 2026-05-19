import { Module } from '@nestjs/common';
import { ConceptLessonsController } from './concept-lessons.controller';
import { ConceptLessonsService } from './concept-lessons.service';
import { ConceptLessonsBootstrap } from './concept-lessons.bootstrap';
import { PracticeProblemsBootstrap } from './practice-problems.bootstrap';
import { ConceptsBootstrap } from './concepts.bootstrap';

@Module({
  controllers: [ConceptLessonsController],
  providers: [
    ConceptLessonsService,
    ConceptLessonsBootstrap,
    PracticeProblemsBootstrap,
    ConceptsBootstrap,
  ],
  exports: [ConceptLessonsService],
})
export class ConceptLessonsModule {}
