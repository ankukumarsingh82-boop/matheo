import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

@Injectable()
export class MemorySummarizerService {
  private readonly logger = new Logger(MemorySummarizerService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('0 2 * * 1')
  async summarizeWeeklyProfiles() {
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const activeUsers = await this.prisma.learningEvent.findMany({
      where: { eventTime: { gte: weekAgo } },
      distinct: ['userId'],
      select: { userId: true },
      take: 500,
    });

    for (const { userId } of activeUsers) {
      try {
        await this.summarizeUserWeek(userId, weekAgo, new Date());
      } catch (error) {
        this.logger.warn(`Weekly summary failed for ${userId}: ${(error as Error).message}`);
      }
    }
  }

  async summarizeUserWeek(userId: string, start: Date, end: Date) {
    const [events, masteries, assessments] = await Promise.all([
      this.prisma.learningEvent.count({ where: { userId, eventTime: { gte: start, lte: end } } }),
      this.prisma.masteryTrajectory.findMany({
        where: { userId },
        include: { concept: { select: { code: true, name: true } } },
        orderBy: { masteryScore: 'asc' },
        take: 3,
      }),
      this.prisma.assessmentResult.findMany({
        where: { userId, gradedAt: { gte: start, lte: end } },
        include: { session: { select: { assessmentType: true, title: true } } },
      }),
    ]);

    const weakNames = masteries.map((row) => row.concept.name).join(', ') || 'none flagged';
    const assessmentLine = assessments.length
      ? assessments.map((row) => `${row.session.title}: ${row.accuracyPct.toFixed(0)}%`).join('; ')
      : 'no assessments submitted';

    const summaryText = `Last week: ${events} learning events. Weak focus: ${weakNames}. Assessments: ${assessmentLine}.`;

    return this.prisma.memorySummary.create({
      data: {
        userId,
        summaryType: 'weekly_mastery',
        summaryText,
        timeWindowStart: start,
        timeWindowEnd: end,
        metadata: {
          eventCount: events,
          assessmentCount: assessments.length,
          weakConcepts: masteries.map((row) => row.concept.code),
        },
      },
    });
  }
}
