import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { TutoringStateService } from '../tutoring-orchestrator/tutoring-state.service';
import type {
  PersonalizationLang,
  StudentPersonalizationCore,
  StudentPersonalizationExtended,
  StudentPersonalizationHints,
  StudentPersonalizationV1,
} from './student-personalization.types';

export interface BuildPersonalizationOpts {
  sessionId?: string;
  problemId?: string;
  lang?: PersonalizationLang;
  callerService?: string;
}

@Injectable()
export class StudentPersonalizationService {
  private readonly logger = new Logger(StudentPersonalizationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tutoringState: TutoringStateService,
  ) {}

  async buildFull(
    userId: string,
    opts: BuildPersonalizationOpts = {},
  ): Promise<StudentPersonalizationV1> {
    const lang: PersonalizationLang = opts.lang ?? 'en';

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, gradeLevel: true, studyGoal: true },
    });
    if (!user) {
      throw new NotFoundException(`User ${userId} not found`);
    }

    const curriculum = this.inferCurriculum(user.studyGoal, user.gradeLevel);
    const state = await this.tutoringState.getState(userId, {
      sessionId: opts.sessionId,
      problemId: opts.problemId,
    });

    const recentAttempts = await this.prisma.attempt.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { isCorrect: true, durationSec: true, hintUsed: true },
    });

    const weekly = await this.prisma.weeklyReport.findFirst({
      where: { userId },
      orderBy: { generatedAt: 'desc' },
      select: { studentSummary: true, mentorMessage: true },
    });
    const weeklyReportSummary = this.truncateWeeklySummary(
      weekly?.studentSummary ?? weekly?.mentorMessage ?? null,
    );

    const core = this.buildCore({
      userId,
      grade: user.gradeLevel,
      lang,
      curriculum,
      state,
      recentAttempts,
      weeklyReportSummary,
    });
    const extended = this.buildExtended(state);
    const hintsForAgent = this.buildHints({
      grade: user.gradeLevel,
      lang,
      curriculum,
      core,
      extended,
      weeklyReportSummary,
    });

    this.logger.log(
      `student-personalization userId=${userId} sessionId=${opts.sessionId ?? '-'} ` +
        `problemId=${opts.problemId ?? '-'} caller=${opts.callerService ?? '-'} ` +
        `tactic=${core.orchestratorTactic}`,
    );

    return {
      schemaVersion: '1.0',
      generatedAt: new Date().toISOString(),
      core,
      extended,
      hintsForAgent,
    };
  }

  private inferCurriculum(
    studyGoal: string | null | undefined,
    gradeLevel: string | null | undefined,
  ): string | null {
    const goal = (studyGoal ?? '').toUpperCase();
    if (goal.includes('JEE')) return 'JEE';
    if (goal.includes('NEET')) return 'NEET';
    if (gradeLevel) return 'NCERT';
    return null;
  }

  private truncateWeeklySummary(text: string | null): string | null {
    if (!text?.trim()) return null;
    const trimmed = text.trim();
    return trimmed.length <= 280 ? trimmed : `${trimmed.slice(0, 277)}...`;
  }

  private buildCore(input: {
    userId: string;
    grade: string | null | undefined;
    lang: PersonalizationLang;
    curriculum: string | null;
    state: Awaited<ReturnType<TutoringStateService['getState']>>;
    recentAttempts: Array<{ isCorrect: boolean; durationSec: number; hintUsed: boolean }>;
    weeklyReportSummary: string | null;
  }): StudentPersonalizationCore {
    return {
      userId: input.userId,
      grade: input.grade ?? null,
      lang: input.lang,
      curriculum: input.curriculum,
      weakConcepts: input.state.weakConcepts.map((w) => ({
        code: w.code,
        name: w.name,
        masteryScore: w.masteryScore,
        pLearned: w.pLearned,
      })),
      activeErrorCodes: input.state.activeErrorPatterns.map((p) => p.errorCode),
      recentAttempts: input.recentAttempts,
      weeklyReportSummary: input.weeklyReportSummary,
      orchestratorTactic: input.state.tactic,
      maxHintLevel: input.state.maxHintLevel,
      policyReason: input.state.reason,
    };
  }

  private buildExtended(
    state: Awaited<ReturnType<TutoringStateService['getState']>>,
  ): StudentPersonalizationExtended {
    return {
      orchestratorEnabled: state.orchestratorEnabled,
      abBucket: state.abBucket,
      perspective: state.perspective,
      zpdChapterCode: state.zpdChapterCode,
      zpdConceptName: state.zpdConceptName,
      weakConceptsDetailed: state.weakConcepts.map((w) => ({
        conceptId: w.conceptId,
        code: w.code,
        masteryScore: w.masteryScore,
        pLearned: w.pLearned,
      })),
      activeErrorPatterns: state.activeErrorPatterns,
      repairContent: state.repairContent,
      catalogSize: state.catalogSize,
      reviewQueue: state.reviewQueue,
    };
  }

  private buildHints(input: {
    grade: string | null | undefined;
    lang: PersonalizationLang;
    curriculum: string | null;
    core: StudentPersonalizationCore;
    extended: StudentPersonalizationExtended;
    weeklyReportSummary: string | null;
  }): StudentPersonalizationHints {
    const weakPart =
      input.core.weakConcepts.length > 0
        ? input.core.weakConcepts
            .map((w) => `${w.code}(${Math.round(w.masteryScore)})`)
            .join(', ')
        : 'none';
    const errPart =
      input.core.activeErrorCodes.length > 0
        ? input.core.activeErrorCodes.join(', ')
        : 'none';

    const parts = [
      `You are a Matheo tutor for grade ${input.grade ?? 'unknown'}, curriculum ${input.curriculum ?? 'unspecified'}, language ${input.lang}. `,
      `Orchestrator tactic: ${input.core.orchestratorTactic} (max hint depth ${input.core.maxHintLevel}). Reason: ${input.core.policyReason}. `,
      `Weak concepts: ${weakPart}. Active error codes: ${errPart}. `,
    ];

    if (input.extended.zpdChapterCode || input.extended.zpdConceptName) {
      parts.push(
        `Focus ZPD: ${input.extended.zpdChapterCode ?? ''} ${input.extended.zpdConceptName ?? ''}. `.trim() + ' ',
      );
    }
    if (input.weeklyReportSummary) {
      parts.push(`Recent weekly insight: ${input.weeklyReportSummary} `);
    }
    parts.push('Never reveal final answers to problems the student is actively solving.');
    if (input.core.orchestratorTactic === 'REPAIR') {
      parts.push(' Repair content is available in extended.repairContent when tactic is REPAIR.');
    }

    return {
      suggestedSystemInstructions: parts.join('').trim(),
      doNotRevealAnswers: true,
    };
  }
}
