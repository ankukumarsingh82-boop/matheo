import { Module } from '@nestjs/common';
import { TeacherClassroomController, ClassJoinCodeController, StudentClassroomController } from './teacher-classroom.controller';
import { TeacherClassroomService } from './teacher-classroom.service';

@Module({
  controllers: [TeacherClassroomController, ClassJoinCodeController, StudentClassroomController],
  providers: [TeacherClassroomService],
  exports: [TeacherClassroomService],
})
export class TeacherClassroomModule {}
