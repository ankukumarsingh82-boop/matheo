import { Module } from '@nestjs/common';
import { TeacherClassroomController, ClassJoinCodeController, StudentClassroomController, ServeFileController } from './teacher-classroom.controller';
import { TeacherClassroomService } from './teacher-classroom.service';
import { MathHelperModule } from '../math-helper/math-helper.module';

@Module({
  imports: [MathHelperModule],
  controllers: [TeacherClassroomController, ClassJoinCodeController, StudentClassroomController, ServeFileController],
  providers: [TeacherClassroomService],
  exports: [TeacherClassroomService],
})
export class TeacherClassroomModule {}
