import { Controller, Get, Headers, Logger, Query, UseGuards } from '@nestjs/common';
import { AgentServiceGuard } from './guards/agent-service.guard';
import { StudentPersonalizationQueryDto } from './dto/student-personalization-query.dto';
import { StudentPersonalizationService } from './student-personalization.service';

@Controller('agents/tools')
@UseGuards(AgentServiceGuard)
export class AgentsToolsController {
  private readonly logger = new Logger(AgentsToolsController.name);

  constructor(private readonly personalization: StudentPersonalizationService) {}

  @Get('student-personalization')
  getStudentPersonalization(
    @Query() query: StudentPersonalizationQueryDto,
    @Headers('x-service') callerService?: string,
  ) {
    if (callerService) {
      this.logger.log(`caller X-Service=${callerService} userId=${query.userId}`);
    }
    return this.personalization.buildFull(query.userId, {
      sessionId: query.sessionId,
      problemId: query.problemId,
      lang: query.lang ?? 'en',
      callerService,
    });
  }
}
