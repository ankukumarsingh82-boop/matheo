import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { MemoryRetrievalService } from './memory-retrieval.service';
import { GraphQueryService } from './graph-query.service';

@UseGuards(JwtAuthGuard)
@Controller('memory')
export class MemoryController {
  constructor(
    private readonly retrieval: MemoryRetrievalService,
    private readonly graph: GraphQueryService,
  ) {}

  @Get('profile')
  getMyProfile(@CurrentUser('id') userId: string) {
    return this.retrieval.buildStudentProfile(userId);
  }

  @Get('students/:userId/concepts/:conceptCode/prerequisites')
  getPrerequisites(
    @CurrentUser('id') requesterId: string,
    @Param('userId') userId: string,
    @Param('conceptCode') conceptCode: string,
  ) {
    const targetId = userId === 'me' ? requesterId : userId;
    return this.graph.missingPrerequisites(targetId, conceptCode);
  }
}
