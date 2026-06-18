import { Module } from '@nestjs/common';
import { TeacherClassroomController, ClassJoinCodeController } from './teacher-classroom.controller';
import { TeacherClassroomService } from './teacher-classroom.service';

@Module({
  controllers: [TeacherClassroomController, ClassJoinCodeController],
  providers: [TeacherClassroomService],
  exports: [TeacherClassroomService],
})
export class TeacherClassroomModule {}
