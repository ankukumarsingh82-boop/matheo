import { Module } from '@nestjs/common';
import { AssignmentGradingModule } from '../assignment-grading/assignment-grading.module';
import { TeacherClassroomModule } from '../teacher-classroom/teacher-classroom.module';
import { GradeAssistController } from './grade-assist.controller';
import { GradeAssistService } from './grade-assist.service';

@Module({
  imports: [TeacherClassroomModule, AssignmentGradingModule],
  controllers: [GradeAssistController],
  providers: [GradeAssistService],
})
export class GradeAssistModule {}
