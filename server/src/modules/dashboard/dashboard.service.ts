import { Prisma } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { ActivityService } from '../activity/activity.service';

@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  async summary(userId: string) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const now = new Date();
    const w1Start = new Date(now);
    w1Start.setDate(w1Start.getDate() - 7);
    const w2Start = new Date(now);
    w2Start.setDate(w2Start.getDate() - 14);

    const [todayAct, streak, weeklyCounts, recentResults] = await Promise.all([
      this.prisma.dailyActivity.findUnique({
        where: { userId_date: { userId, date: today } },
        select: { durationMin: true },
      }),
      this.activity.streak(userId),
      this.prisma.$queryRaw<
        Array<{
          thisWeekTotal: number;
          thisWeekCorrect: number;
          lastWeekTotal: number;
          lastWeekCorrect: number;
        }>
      >(Prisma.sql`
        select
          count(*) filter (where "createdAt" >= ${w1Start})::int as "thisWeekTotal",
          count(*) filter (where "createdAt" >= ${w1Start} and "isCorrect" = true)::int as "thisWeekCorrect",
          count(*) filter (where "createdAt" >= ${w2Start} and "createdAt" < ${w1Start})::int as "lastWeekTotal",
          count(*) filter (
            where "createdAt" >= ${w2Start}
              and "createdAt" < ${w1Start}
              and "isCorrect" = true
          )::int as "lastWeekCorrect"
        from "Attempt"
        where "userId" = ${userId}
          and "createdAt" >= ${w2Start}
      `),
      this.prisma.mockExamResult.findMany({
        where: { userId },
        orderBy: { takenAt: 'desc' },
        take: 2,
        select: { grade: true },
      }),
    ]);
    const counts = weeklyCounts[0] ?? {
      thisWeekTotal: 0,
      thisWeekCorrect: 0,
      lastWeekTotal: 0,
      lastWeekCorrect: 0,
    };

    const accuracy = (correct: number, total: number) =>
      total === 0 ? 0 : Math.round((correct / total) * 100);
    const weeklyAccuracy = accuracy(counts.thisWeekCorrect, counts.thisWeekTotal);
    const lastWeeklyAccuracy = accuracy(counts.lastWeekCorrect, counts.lastWeekTotal);
    const weeklyAccuracyDelta =
      counts.lastWeekTotal === 0 ? 0 : weeklyAccuracy - lastWeeklyAccuracy;
    const expectedGrade: number | null = recentResults[0]?.grade ?? null;
    const expectedGradeFrom: number | null = recentResults[1]?.grade ?? expectedGrade;

    return {
      todayMinutes: todayAct?.durationMin ?? 0,
      todayGoalMinutes: 180,
      streakDays: streak.days,
      weeklyAccuracy,
      weeklyAccuracyDelta,
      expectedGrade,
      expectedGradeFrom,
    };
  }
}
