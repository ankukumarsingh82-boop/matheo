import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { MemoryRetrievalService } from './memory-retrieval.service';
import { GraphQueryService } from './graph-query.service';
import { PersonalizationContextService } from './consolidation/personalization-context.service';

@UseGuards(JwtAuthGuard)
@Controller('memory')
export class MemoryController {
  constructor(
    private readonly retrieval: MemoryRetrievalService,
    private readonly graph: GraphQueryService,
    private readonly personalization: PersonalizationContextService,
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

  /**
   * Dedicated personalization pack for LLM consumers:
   * Tier-2 chapter note + consolidated patterns + slim semantic slice.
   */
  @Get('students/:userId/personalization-context')
  getPersonalizationContext(
    @CurrentUser('id') requesterId: string,
    @Param('userId') userId: string,
    @Query('chapterCode') chapterCode?: string,
    @Query('chapterLabel') chapterLabel?: string,
    @Query('grade') gradeRaw?: string,
  ) {
    const targetId = userId === 'me' ? requesterId : userId;
    const grade =
      gradeRaw != null && String(gradeRaw).trim() !== ''
        ? Number(gradeRaw)
        : null;
    return this.personalization.getPersonalizationContext({
      userId: targetId,
      chapterCode: chapterCode ?? null,
      chapterLabel: chapterLabel ?? null,
      grade: Number.isFinite(grade as number) ? (grade as number) : null,
    });
  }
}
