import { Module } from '@nestjs/common';
import { TeacherClassroomModule } from '../teacher-classroom/teacher-classroom.module';

/**
 * Re-exports teacher analytics via TeacherClassroomModule where routes are registered.
 * Keeps analytics code colocated under teacher-analytics/ without a separate controller.
 */
@Module({
  imports: [TeacherClassroomModule],
  exports: [TeacherClassroomModule],
})
export class TeacherAnalyticsModule {}
