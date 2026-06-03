import { Body, Controller, Headers, HttpCode, Post, UseGuards } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';

/**
 * 프론트엔드 명시적 트래킹 엔드포인트.
 *
 * fire-and-forget. 응답은 항상 빠르게 200.
 */
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly service: AnalyticsService) {}

  @Public()
  @Post('public-events')
  @HttpCode(200)
  async recordPublic(
    @Body() body: { eventType: string; payload?: any; sessionId?: string },
    @Headers('user-agent') userAgent: string | undefined,
  ) {
    await this.service.record({
      userId: null,
      eventType: body.eventType,
      payload: body.payload,
      sessionId: body.sessionId,
      userAgent,
      source: 'frontend',
    });
    return { ok: true };
  }

  @UseGuards(JwtAuthGuard)
  @Post('events')
  @HttpCode(200)
  async record(
    @CurrentUser('id') userId: string,
    @Body() body: { eventType: string; payload?: any; sessionId?: string },
    @Headers('user-agent') userAgent: string | undefined,
  ) {
    await this.service.record({
      userId,
      eventType: body.eventType,
      payload: body.payload,
      sessionId: body.sessionId,
      userAgent,
      source: 'frontend',
    });
    return { ok: true };
  }
}
