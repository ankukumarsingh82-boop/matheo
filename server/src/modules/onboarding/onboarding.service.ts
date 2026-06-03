import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto';
import { UpdateOnboardingSessionDto } from './dto/update-onboarding-session.dto';

@Injectable()
export class OnboardingService {
  constructor(private readonly prisma: PrismaService) {}

  async getSession(userId: string) {
    return this.prisma.onboardingSession.findUnique({
      where: { userId },
    });
  }

  async updateSession(userId: string, dto: UpdateOnboardingSessionDto) {
    const existing = await this.prisma.onboardingSession.findUnique({
      where: { userId },
    });
    const screensViewed = this.mergeScreens(existing?.screensViewed ?? [], dto);
    const draft = this.mergeDraft(existing?.draft, dto.draft);

    return this.prisma.onboardingSession.upsert({
      where: { userId },
      update: {
        ...(dto.entryPoint ? { entryPoint: dto.entryPoint } : {}),
        ...(dto.currentStep ? { currentStep: dto.currentStep } : {}),
        ...(screensViewed ? { screensViewed } : {}),
        ...(draft !== undefined ? { draft: draft as Prisma.InputJsonValue } : {}),
      },
      create: {
        userId,
        entryPoint: dto.entryPoint ?? 'email',
        currentStep: dto.currentStep ?? 'role',
        screensViewed,
        ...(draft !== undefined ? { draft: draft as Prisma.InputJsonValue } : {}),
      },
    });
  }

  async complete(userId: string, dto: CompleteOnboardingDto) {
    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('name cannot be empty');
    }

    const completedAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          name,
          role: dto.role,
          ...(dto.role === 'STUDENT' && dto.gradeLevel ? { gradeLevel: dto.gradeLevel } : {}),
          ...(dto.role === 'STUDENT' && dto.examDate ? { examDate: new Date(dto.examDate) } : {}),
          ...(dto.role !== 'STUDENT' ? { studyGoal: null, gradeLevel: null } : {}),
        },
      });

      const session = await tx.onboardingSession.findUnique({
        where: { userId },
      });
      const screensViewed = this.mergeScreens(session?.screensViewed ?? [], {
        currentStep: 'done',
        screensViewed: ['done'],
      });
      const draft = this.mergeDraft(session?.draft, {
        name,
        role: dto.role,
        gradeLevel: dto.gradeLevel ?? null,
        examDate: dto.examDate ?? null,
        language: dto.language ?? null,
      });

      await tx.onboardingSession.upsert({
        where: { userId },
        update: {
          currentStep: 'done',
          screensViewed,
          draft: draft as Prisma.InputJsonValue,
          completedAt,
        },
        create: {
          userId,
          entryPoint: 'email',
          currentStep: 'done',
          screensViewed,
          draft: draft as Prisma.InputJsonValue,
          completedAt,
        },
      });
    });

    return { ok: true, completedAt: completedAt.toISOString() };
  }

  private mergeScreens(existing: string[], dto: Pick<UpdateOnboardingSessionDto, 'currentStep' | 'screensViewed'>) {
    const merged = new Set(existing);
    if (dto.currentStep) {
      merged.add(dto.currentStep);
    }
    for (const value of dto.screensViewed ?? []) {
      if (value) merged.add(value);
    }
    return Array.from(merged);
  }

  private mergeDraft(current: unknown, next?: Record<string, unknown>) {
    if (!next) {
      return current as Record<string, unknown> | undefined;
    }
    const base =
      current && typeof current === 'object' && !Array.isArray(current)
        ? (current as Record<string, unknown>)
        : {};
    return { ...base, ...next };
  }
}
