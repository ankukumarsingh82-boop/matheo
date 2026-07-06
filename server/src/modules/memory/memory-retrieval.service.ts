import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

@Injectable()
export class MemoryRetrievalService {
  constructor(private readonly prisma: PrismaService) {}

  async buildStudentProfile(userId: string) {
    const [user, masteries, preferences, summaries, recentEvidence] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { gradeLevel: true, studyGoal: true },
      }),
      this.prisma.masteryTrajectory.findMany({
        where: { userId },
        include: { concept: { select: { code: true, name: true } } },
        orderBy: { masteryScore: 'asc' },
        take: 20,
      }),
      this.prisma.studentPreference.findMany({ where: { userId } }),
      this.prisma.memorySummary.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 3,
      }),
      this.prisma.conceptEvidence.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { concept: { select: { code: true } } },
      }),
    ]);

    const weakConcepts = masteries
      .filter((row) => row.masteryScore < 70 && row.evidenceCount > 0)
      .slice(0, 5)
      .map((row) => ({
        conceptCode: row.concept.code,
        conceptName: row.concept.name,
        masteryScore: row.masteryScore,
        evidenceCount: row.evidenceCount,
        trend: row.trend,
      }));

    return {
      userId,
      gradeLevel: user?.gradeLevel ?? null,
      studyGoal: user?.studyGoal ?? null,
      preferredLanguage: (preferences.find((p) => p.preferenceKey === 'language')?.preferenceValue) ?? 'en',
      weakConcepts,
      conceptMasteries: masteries.map((row) => ({
        conceptCode: row.concept.code,
        masteryScore: row.masteryScore,
        evidenceCount: row.evidenceCount,
        trend: row.trend,
        recentAccuracy: row.recentAccuracy,
      })),
      preferences: Object.fromEntries(
        preferences.map((row) => [row.preferenceKey, row.preferenceValue]),
      ),
      recentSummaries: summaries.map((row) => row.summaryText),
      recentEvidence: recentEvidence.map((row) => ({
        conceptCode: row.concept.code,
        evidenceType: row.evidenceType,
        signal: row.signal,
        summary: row.summary,
        createdAt: row.createdAt,
      })),
    };
  }
}
