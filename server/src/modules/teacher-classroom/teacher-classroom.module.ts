import { Module } from '@nestjs/common';
import { MathOcrModule } from '../../infrastructure/math-ocr/math-ocr.module';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { KbModule } from '../kb/kb.module';
import { MathHelperModule } from '../math-helper/math-helper.module';
import { AssignmentGradingModule } from '../assignment-grading/assignment-grading.module';
import { MemoryModule } from '../memory/memory.module';
import { TeacherClassroomController, ClassJoinCodeController, StudentClassroomController, ServeFileController } from './teacher-classroom.controller';
import { PostHomeworkRecommendationService } from './post-homework-recommendation.service';
import { TeacherClassroomService } from './teacher-classroom.service';
import { QuickWorksheetPlanner } from './quick-worksheet/quick-worksheet.planner';
import { WorksheetPdfService } from './worksheet-pdf.service';
import { WorksheetExtractService } from './worksheet-extract.service';
import { WorksheetAiEditService } from './worksheet-ai-edit.service';
import { TeacherAnalyticsService } from '../teacher-analytics/teacher-analytics.service';

@Module({
  imports: [KbModule, MathOcrModule, MathHelperModule, AssignmentGradingModule, StorageModule, MemoryModule],
  controllers: [TeacherClassroomController, ClassJoinCodeController, StudentClassroomController, ServeFileController],
  providers: [
    TeacherClassroomService,
    TeacherAnalyticsService,
    PostHomeworkRecommendationService,
    QuickWorksheetPlanner,
    WorksheetPdfService,
    WorksheetExtractService,
    WorksheetAiEditService,
  ],
  exports: [TeacherClassroomService, TeacherAnalyticsService, PostHomeworkRecommendationService],
})
export class TeacherClassroomModule {}
