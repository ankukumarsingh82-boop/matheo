import { Module } from '@nestjs/common';
import { AttemptsModule } from '../attempts/attempts.module';
import { MathHelperModule } from '../math-helper/math-helper.module';
import { ReportsModule } from '../reports/reports.module';
import { ConceptResolverService } from '../../common/curriculum/concept-resolver.service';
import { AssessmentsController } from './assessments.controller';
import { AssessmentsService } from './assessments.service';
import { AssessmentsRepository } from './assessments.repository';

@Module({
  imports: [AttemptsModule, MathHelperModule, ReportsModule],
  controllers: [AssessmentsController],
  providers: [AssessmentsService, AssessmentsRepository, ConceptResolverService],
  exports: [AssessmentsService],
})
export class AssessmentsModule {}
