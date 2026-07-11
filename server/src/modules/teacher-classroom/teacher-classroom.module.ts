import { Module } from '@nestjs/common';
import { TeacherClassroomController, ClassJoinCodeController, StudentClassroomController, ServeFileController } from './teacher-classroom.controller';
import { TeacherClassroomService } from './teacher-classroom.service';
import { MathHelperModule } from '../math-helper/math-helper.module';
import { StorageModule } from '../../infrastructure/storage/storage.module';

@Module({
  imports: [MathHelperModule, StorageModule],
  controllers: [TeacherClassroomController, ClassJoinCodeController, StudentClassroomController, ServeFileController],
  providers: [TeacherClassroomService],
  exports: [TeacherClassroomService],
})
export class TeacherClassroomModule {}
