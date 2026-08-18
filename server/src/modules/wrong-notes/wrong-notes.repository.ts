import { ErrorCode, ErrorType } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { NoteStatus } from '../../common/enums/note-status.enum';
import { ERROR_TYPE_LABEL_KO } from '../../common/enums/error-type.enum';
import { DIFFICULTY_LABEL_KO } from '../../common/enums/difficulty.enum';
import {
  errorTypeFromErrorCodes,
  normalizeErrorCodes,
  primaryErrorCode,
} from '../../common/utils/error-classification.util';
import { Lang } from '../../common/i18n/current-lang.decorator';
import {
  UNIT_NAME_EN,
  SUB_UNIT_NAME_EN,
  DIFFICULTY_EN,
  ERROR_TYPE_EN,
  SOURCE_EN,
  INSIGHT_EN,
  PROBLEM_EN,
  CONCEPT_EN,
  FORMULA_EN,
} from '../../common/i18n/content-en';
import {
  UNIT_NAME_HI,
  SUB_UNIT_NAME_HI,
  DIFFICULTY_HI,
  ERROR_TYPE_HI,
} from '../../common/i18n/content-hi';
import { questionNumberForWorksheetQuestion } from '../assignment-grading/grading-setup.mapper';
import { formatHomeworkNoteTitle, homeworkQuestionIdFromSource } from './homework-note-title';

function pickUnit(name: string, lang: Lang): string {
  if (lang === 'hi') return UNIT_NAME_HI[name] ?? UNIT_NAME_EN[name] ?? name;
  if (lang === 'en') return UNIT_NAME_EN[name] ?? name;
  return name;
}
function pickSub(name: string, lang: Lang): string {
  if (lang === 'hi') return SUB_UNIT_NAME_HI[name] ?? SUB_UNIT_NAME_EN[name] ?? name;
  if (lang === 'en') return SUB_UNIT_NAME_EN[name] ?? name;
  return name;
}
function pickDifficulty(key: string, lang: Lang): string {
  if (lang === 'hi') return DIFFICULTY_HI[key] ?? DIFFICULTY_EN[key] ?? key;
  if (lang === 'en') return DIFFICULTY_EN[key] ?? key;
  return DIFFICULTY_LABEL_KO[key as keyof typeof DIFFICULTY_LABEL_KO] ?? key;
}
function pickErrorType(key: string, lang: Lang): string {
  if (lang === 'hi')
    return ERROR_TYPE_HI[key] ?? ERROR_TYPE_EN[key as keyof typeof ERROR_TYPE_EN] ?? key;
  if (lang === 'en') return ERROR_TYPE_EN[key as keyof typeof ERROR_TYPE_EN] ?? key;
  return ERROR_TYPE_LABEL_KO[key as keyof typeof ERROR_TYPE_LABEL_KO] ?? key;
}

const formatDate = (d: Date, lang: Lang) => {
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (lang === 'hi') {
    if (days <= 1) return 'आज';
    if (days < 7) return `${days} दिन पहले`;
    if (days < 30) return `${Math.floor(days / 7)} सप्ताह पहले`;
    return `${Math.floor(days / 30)} माह पहले`;
  }
  if (lang !== 'ko') {
    if (days <= 1) return 'today';
    if (days < 7) return `${days}d ago`;
    if (days < 30) return `${Math.floor(days / 7)}w ago`;
    return `${Math.floor(days / 30)}mo ago`;
  }
  if (days <= 1) return '오늘';
  if (days < 7) return `${days}일 전`;
  if (days < 30) return `${Math.floor(days / 7)}주 전`;
  return `${Math.floor(days / 30)}개월 전`;
};

const formatDueIn = (next: Date | null, lang: Lang): string | null => {
  if (!next) return null;
  const ms = next.getTime() - Date.now();
  const days = Math.ceil(ms / 86400000);
  if (lang === 'hi') {
    if (ms <= 0) return 'अभी समीक्षा';
    if (days <= 1) return 'कल';
    return `${days} दिन में`;
  }
  if (lang !== 'ko') {
    if (ms <= 0) return 'Review now';
    if (days <= 1) return 'Tomorrow';
    return `In ${days}d`;
  }
  if (ms <= 0) return '복습 필요';
  if (days <= 1) return '내일';
  return `${days}일 후`;
};

const wrongNoteSummaryProblemSelect = {
  source: true,
  body: true,
  imageUrl: true,
  difficulty: true,
  unit: { select: { name: true } },
  subUnit: { select: { name: true } },
  conceptLesson: { select: { chapterCode: true } },
} as const;

const wrongNoteSummarySelect = {
  id: true,
  problemId: true,
  errorType: true,
  errorCodes: true,
  insight: true,
  createdAt: true,
  similarCount: true,
  status: true,
  easinessFactor: true,
  repetitionCount: true,
  intervalDays: true,
  nextReviewAt: true,
  lapseCount: true,
  problem: {
    select: wrongNoteSummaryProblemSelect,
  },
} as const;

const wrongNoteDetailSelect = {
  ...wrongNoteSummarySelect,
  insightJson: true,
  problem: {
    select: {
      ...wrongNoteSummaryProblemSelect,
      answer: true,
      concept: true,
      formula: true,
    },
  },
} as const;

function noteModeFromSource(source: string): 'manual' | 'ai_solve' | 'practice' {
  if (source.startsWith('Manual Wrong Note')) return 'manual';
  if (source.startsWith('AI Solve')) return 'ai_solve';
  return 'practice';
}

const toSummaryShape = (n: any, lang: Lang = 'ko', displayProblem?: string) => {
  const unitKo = n.problem.unit.name;
  const subUnitKo = n.problem.subUnit?.name ?? '';
  const sourceKo = n.problem.source;
  const insightKo = n.insight;
  const bodyKo = n.problem.body as string;
  const en = PROBLEM_EN[sourceKo];
  const problemBody = lang !== 'ko' && en?.body ? en.body : bodyKo;
  const normalizedErrorCodes = normalizeErrorCodes(
    n.errorCodes as ErrorCode[] | undefined,
    n.errorType as ErrorType,
  );
  const resolvedErrorType = errorTypeFromErrorCodes(normalizedErrorCodes, n.errorType as ErrorType);
  const localizedSource = lang !== 'ko' ? (SOURCE_EN[sourceKo] ?? sourceKo) : sourceKo;
  return {
    id: n.id,
    problemId: n.problemId,
    noteMode: noteModeFromSource(sourceKo),
    chapterCode:
      (n.problem as { conceptLesson?: { chapterCode?: string | null } | null })?.conceptLesson
        ?.chapterCode ?? null,
    problem: displayProblem ?? localizedSource,
    problemBody,
    problemImageUrl: n.problem.imageUrl ?? null,
    unit: pickUnit(unitKo, lang),
    subUnit: pickSub(subUnitKo, lang),
    errorType: pickErrorType(resolvedErrorType, lang),
    errorTypeRaw: resolvedErrorType,
    errorCodes: normalizedErrorCodes,
    primaryErrorCode: primaryErrorCode(normalizedErrorCodes, resolvedErrorType),
    insight: lang !== 'ko' ? (INSIGHT_EN[insightKo] ?? insightKo) : insightKo,
    diff: pickDifficulty(n.problem.difficulty, lang),
    date: formatDate(n.createdAt, lang),
    similarCount: n.similarCount,
    status: n.status.toLowerCase(),
    easinessFactor: Math.round((n.easinessFactor ?? 2.5) * 100) / 100,
    repetitionCount: n.repetitionCount ?? 0,
    intervalDays: n.intervalDays ?? 0,
    nextReviewAt: n.nextReviewAt ? n.nextReviewAt.toISOString() : null,
    dueIn: formatDueIn(n.nextReviewAt, lang),
    isDue: n.nextReviewAt ? n.nextReviewAt.getTime() <= Date.now() : true,
    lapseCount: n.lapseCount ?? 0,
  };
};

const toDetailShape = (n: any, lang: Lang = 'ko', displayProblem?: string) => {
  const sourceKo = n.problem.source;
  const en = PROBLEM_EN[sourceKo];
  const answerKo = n.problem.answer as string;
  const conceptKo = (n.problem.concept ?? null) as string | null;
  const formulaKo = (n.problem.formula ?? null) as string | null;

  return {
    ...toSummaryShape(n, lang, displayProblem),
    problemAnswer: lang !== 'ko' && en?.answer ? en.answer : answerKo,
    problemConcept: lang !== 'ko' && CONCEPT_EN[sourceKo] ? CONCEPT_EN[sourceKo] : conceptKo,
    problemFormula: lang !== 'ko' && FORMULA_EN[sourceKo] ? FORMULA_EN[sourceKo] : formulaKo,
    markingAnalysis: n.insightJson ?? null,
  };
};

@Injectable()
export class WrongNotesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async aggregateStats(userId: string, classId?: string) {
    const all = await this.prisma.wrongNote.findMany({
      where: { userId, ...this.buildWhere(userId, { classId }) },
      select: { status: true, problemId: true, nextReviewAt: true },
    });
    const total = all.length;
    const analyzed = all.filter((n) => n.status !== 'PENDING').length;
    const mastered = all.filter((n) => n.status === 'MASTERED').length;
    const now = Date.now();
    const dueCount = all.filter(
      (n) => n.status !== 'MASTERED' && (!n.nextReviewAt || n.nextReviewAt.getTime() <= now),
    ).length;

    // 재출제 정답률: 오답으로 등록된 problem의 isCorrect 비율 (creation 이후 attempts)
    let retryAccuracy = 0;
    if (all.length > 0) {
      const problemIds = all.map((n) => n.problemId);
      const retries = await this.prisma.attempt.findMany({
        where: { userId, problemId: { in: problemIds } },
        orderBy: { createdAt: 'asc' },
      });
      // 각 문제의 첫 attempt 이후의 attempts만 (= 재시도)
      const firstByProblem = new Map<string, Date>();
      for (const a of retries) {
        if (!firstByProblem.has(a.problemId)) firstByProblem.set(a.problemId, a.createdAt);
      }
      const onlyRetries = retries.filter((a) => {
        const first = firstByProblem.get(a.problemId)!;
        return a.createdAt.getTime() > first.getTime();
      });
      const correctCount = onlyRetries.filter((a) => a.isCorrect).length;
      retryAccuracy =
        onlyRetries.length > 0 ? Math.round((correctCount / onlyRetries.length) * 100) : 0;
    }

    return {
      total,
      analyzed,
      mastered,
      masteredPct: total ? Math.round((mastered / total) * 100) : 0,
      retryAccuracy,
      dueCount,
    };
  }

  async findDue(userId: string, limit?: number, lang: Lang = 'ko') {
    const now = new Date();
    const rows = await this.prisma.wrongNote.findMany({
      where: {
        userId,
        status: { not: 'MASTERED' },
        OR: [
          { nextReviewAt: null }, // 미복습
          { nextReviewAt: { lte: now } }, // 만기
        ],
      },
      orderBy: [{ nextReviewAt: { sort: 'asc', nulls: 'first' } }, { occurrences: 'desc' }],
      ...(limit ? { take: limit } : {}),
      select: wrongNoteSummarySelect,
    });
    return this.mapSummaries(rows, lang);
  }

  async applyReview(
    userId: string,
    id: string,
    sm2: {
      easinessFactor: number;
      repetitionCount: number;
      intervalDays: number;
      nextReviewAt: Date;
      lapsed: boolean;
    },
  ) {
    return this.prisma.wrongNote.update({
      where: { id, userId },
      data: {
        easinessFactor: sm2.easinessFactor,
        repetitionCount: sm2.repetitionCount,
        intervalDays: sm2.intervalDays,
        nextReviewAt: sm2.nextReviewAt,
        lastReviewedAt: new Date(),
        ...(sm2.lapsed
          ? { lapseCount: { increment: 1 }, status: 'ANALYZING' as const }
          : { status: 'ANALYZING' as const }),
      },
    });
  }

  async findRecent(userId: string, limit: number, lang: Lang = 'ko') {
    const rows = await this.prisma.wrongNote.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: wrongNoteSummarySelect,
    });
    return this.mapSummaries(rows, lang);
  }

  async list(userId: string, query: any, lang: Lang = 'ko') {
    const rows = await this.prisma.wrongNote.findMany({
      where: { userId, ...this.buildWhere(userId, query) },
      orderBy: this.buildOrderBy(query),
      select: wrongNoteSummarySelect,
    });
    return this.mapSummaries(rows, lang);
  }

  async findOne(userId: string, id: string, lang: Lang = 'ko') {
    const n = await this.prisma.wrongNote.findFirstOrThrow({
      where: { id, userId },
      select: wrongNoteDetailSelect,
    });
    const qid = homeworkQuestionIdFromSource(n.problem.source);
    const titles = await this.homeworkTitlesByQuestionId(qid ? [qid] : []);
    return toDetailShape(n, lang, qid ? titles.get(qid) : undefined);
  }

  create(userId: string, dto: any) {
    const errorCodes = normalizeErrorCodes(dto.errorCodes, dto.errorType);
    const data = { ...dto };
    delete data.studentAnswer;
    return this.prisma.wrongNote.upsert({
      where: { userId_problemId: { userId, problemId: dto.problemId } },
      update: {
        occurrences: { increment: 1 },
        errorType: errorTypeFromErrorCodes(errorCodes, dto.errorType ?? ErrorType.OTHER),
        errorCodes,
        insight: dto.insight ?? '',
      },
      create: {
        userId,
        ...data,
        insight: dto.insight ?? '',
        errorType: errorTypeFromErrorCodes(errorCodes, dto.errorType ?? ErrorType.OTHER),
        errorCodes,
      },
      select: { id: true },
    });
  }

  updateStatus(userId: string, id: string, status: NoteStatus) {
    return this.prisma.wrongNote.update({
      where: { id, userId },
      data: { status, masteredAt: status === NoteStatus.MASTERED ? new Date() : null },
    });
  }

  private buildWhere(userId: string, q: any) {
    const where: any = {};
    const problemWhere: any = {};
    if (q?.unitName && q.unitName !== '전체') problemWhere.unit = { name: q.unitName };
    if (q?.classId) {
      problemWhere.attempts = {
        some: {
          userId,
          assignmentSubmission: { assignment: { classId: q.classId } },
        },
      };
    }
    if (Object.keys(problemWhere).length) where.problem = problemWhere;
    if (q?.errorType) where.errorType = q.errorType;
    if (q?.status) where.status = q.status;
    return where;
  }

  private buildOrderBy(q: any) {
    return q?.sort === 'oldest' ? { createdAt: 'asc' as const } : { createdAt: 'desc' as const };
  }

  private async mapSummaries(rows: Array<{ problem: { source: string } }>, lang: Lang) {
    const questionIds = [
      ...new Set(
        rows
          .map((row) => homeworkQuestionIdFromSource(row.problem.source))
          .filter((id): id is string => !!id),
      ),
    ];
    const titles = await this.homeworkTitlesByQuestionId(questionIds);
    return rows.map((row) => {
      const qid = homeworkQuestionIdFromSource(row.problem.source);
      return toSummaryShape(row, lang, qid ? titles.get(qid) : undefined);
    });
  }

  private async homeworkTitlesByQuestionId(questionIds: string[]): Promise<Map<string, string>> {
    const titles = new Map<string, string>();
    if (!questionIds.length) return titles;

    const questions = await this.prisma.worksheetQuestion.findMany({
      where: { id: { in: questionIds } },
      select: {
        id: true,
        position: true,
        questionRef: true,
        metadata: true,
        worksheetDraft: {
          select: {
            title: true,
            publishedAssignments: {
              select: { title: true },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
      },
    });

    for (const question of questions) {
      const questionNumber = questionNumberForWorksheetQuestion({
        position: question.position,
        questionRef: question.questionRef,
        metadata: question.metadata,
      } as Parameters<typeof questionNumberForWorksheetQuestion>[0]);
      titles.set(
        question.id,
        formatHomeworkNoteTitle({
          assignmentTitle: question.worksheetDraft.publishedAssignments[0]?.title,
          draftTitle: question.worksheetDraft.title,
          questionNumber,
        }),
      );
    }

    for (const id of questionIds) {
      if (!titles.has(id)) titles.set(id, formatHomeworkNoteTitle({}));
    }
    return titles;
  }
}
