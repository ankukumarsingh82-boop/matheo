import { Module } from '@nestjs/common';
import { MathOcrModule } from '../../infrastructure/math-ocr/math-ocr.module';
import { StorageModule } from '../../infrastructure/storage/storage.module';
import { KbModule } from '../kb/kb.module';
import { MathHelperModule } from '../math-helper/math-helper.module';
import { AssignmentGradingModule } from '../assignment-grading/assignment-grading.module';
import { TeacherClassroomController, ClassJoinCodeController, StudentClassroomController, ServeFileController } from './teacher-classroom.controller';
import { TeacherClassroomService } from './teacher-classroom.service';
import { QuickWorksheetPlanner } from './quick-worksheet/quick-worksheet.planner';
import { WorksheetPdfService } from './worksheet-pdf.service';
import { WorksheetExtractService } from './worksheet-extract.service';
import { WorksheetAiEditService } from './worksheet-ai-edit.service';

@Module({
  imports: [KbModule, MathOcrModule, MathHelperModule, AssignmentGradingModule, StorageModule],
  controllers: [TeacherClassroomController, ClassJoinCodeController, StudentClassroomController, ServeFileController],
  providers: [TeacherClassroomService, QuickWorksheetPlanner, WorksheetPdfService, WorksheetExtractService, WorksheetAiEditService],
  exports: [TeacherClassroomService],
})
export class TeacherClassroomModule {}
