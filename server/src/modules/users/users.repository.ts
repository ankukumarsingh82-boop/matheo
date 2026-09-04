import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';

@Injectable()
export class UsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: any) { return this.prisma.user.create({ data }); }
  findById(id: string) { return this.prisma.user.findUnique({ where: { id } }); }
  findByEmail(email: string) { return this.prisma.user.findUnique({ where: { email } }); }
  findByPhone(phone: string) { return this.prisma.user.findUnique({ where: { phone } }); }
  update(id: string, data: any) { return this.prisma.user.update({ where: { id }, data }); }

  async hardDelete(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, email: true },
    });
    if (!user) return null;

    await this.prisma.$transaction(async (tx) => {
      await tx.user.updateMany({
        where: { childOfUserId: id },
        data: { childOfUserId: null },
      });

      await tx.authAuditLog.deleteMany({
        where: {
          OR: [{ userId: id }, ...(user.email ? [{ email: user.email }] : [])],
        },
      });
      await tx.passwordResetToken.deleteMany({ where: { userId: id } });
      await tx.emailVerificationToken.deleteMany({ where: { userId: id } });
      await tx.analyticsEvent.deleteMany({ where: { userId: id } });
      await tx.contentIngestJob.deleteMany({ where: { uploadedById: id } });
      await tx.feedback.deleteMany({ where: { raterId: id } });
      await tx.teacherOverride.deleteMany({
        where: {
          OR: [{ teacherId: id }, { userId: id }],
        },
      });
      await tx.recommendationLog.deleteMany({ where: { userId: id } });
      await tx.errorPatternProfile.deleteMany({ where: { userId: id } });
      await tx.masteryEvent.deleteMany({ where: { userId: id } });
      await tx.masteryTrajectory.deleteMany({ where: { userId: id } });
      await tx.lLMAnalysisLog.deleteMany({ where: { userId: id } });
      await tx.lLMAnalysisJob.deleteMany({ where: { userId: id } });
      await tx.wrongNote.deleteMany({ where: { userId: id } });
      await tx.attempt.deleteMany({ where: { userId: id } });
      await tx.studySession.deleteMany({ where: { userId: id } });
      await tx.mockExamResult.deleteMany({ where: { userId: id } });
      await tx.dailyActivity.deleteMany({ where: { userId: id } });
      await tx.masterySnapshot.deleteMany({ where: { userId: id } });
      await tx.conceptProgress.deleteMany({ where: { userId: id } });
      await tx.weeklyReport.deleteMany({ where: { userId: id } });
      await tx.deviceToken.deleteMany({ where: { userId: id } });
      await tx.consent.deleteMany({ where: { userId: id } });
      await tx.user.delete({ where: { id } });
    });

    return { ok: true };
  }

  async exportAll(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
      include: {
        attempts: { take: 10000, orderBy: { createdAt: 'desc' } },
        wrongNotes: { take: 10000, orderBy: { createdAt: 'desc' } },
        studySessions: { take: 5000, orderBy: { startedAt: 'desc' } },
        mockExamResults: { take: 1000, orderBy: { takenAt: 'desc' } },
        activities: { take: 5000, orderBy: { date: 'desc' } },
        masteries: true,
        weeklyReports: { take: 200, orderBy: { generatedAt: 'desc' } },
        analyticsEvents: { take: 5000, orderBy: { createdAt: 'desc' } },
        deviceTokens: true,
        authAuditLogs: { take: 1000, orderBy: { createdAt: 'desc' } },
      },
    });
  }
}
