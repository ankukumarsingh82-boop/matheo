import { Controller, Get, Param, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AdminGuard } from '../../common/guards/admin.guard';
import { AdminAuditInterceptor } from './admin-audit.interceptor';
import { AdminCognitiveService } from './admin-cognitive.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@UseInterceptors(AdminAuditInterceptor)
@Controller('admin/cognitive')
export class AdminCognitiveController {
  constructor(private readonly service: AdminCognitiveService) {}

  @Get('students')
  listStudents(@Query('q') q?: string, @Query('limit') limit?: string) {
    return this.service.listStudents({
      q,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('students/:userId')
  getStudent(@Param('userId') userId: string) {
    return this.service.getStudentSummary(userId);
  }

  @Get('students/:userId/mastery')
  getMastery(
    @Param('userId') userId: string,
    @Query('chapterCode') chapterCode?: string,
  ) {
    return this.service.getMastery(userId, chapterCode);
  }

  @Get('students/:userId/evidence')
  getEvidence(
    @Param('userId') userId: string,
    @Query('bucketType') bucketType?: string,
    @Query('bucketId') bucketId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.service.getEvidence({
      userId,
      bucketType: bucketType ?? 'CONCEPT',
      bucketId: bucketId ?? '',
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('students/:userId/memory')
  getMemory(
    @Param('userId') userId: string,
    @Query('chapterCode') chapterCode?: string,
  ) {
    return this.service.getMemory(userId, chapterCode);
  }

  @Get('students/:userId/working-memory')
  getWorkingMemory(@Param('userId') userId: string) {
    return this.service.getWorkingMemory(userId);
  }
}
