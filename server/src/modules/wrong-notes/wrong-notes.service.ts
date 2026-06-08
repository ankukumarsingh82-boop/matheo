import { Injectable, NotFoundException } from '@nestjs/common';
import { ErrorType, NoteStatus, Prisma } from '@prisma/client';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { WrongNotesRepository } from './wrong-notes.repository';
import { SimilarFinderService } from './services/similar-finder.service';
import { SpacedRepetitionService } from './services/spaced-repetition.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { CreateWrongNoteDto } from './dto/create-wrong-note.dto';
import { QueryWrongNotesDto } from './dto/query-wrong-notes.dto';
import { ReviewWrongNoteDto } from './dto/review-wrong-note.dto';
import { Lang } from '../../common/i18n/current-lang.decorator';
import { MathHelperService } from '../math-helper/math-helper.service';
import { errorTypeFromErrorCodes, normalizeErrorCodes } from '../../common/utils/error-classification.util';

@Injectable()
export class WrongNotesService {
  constructor(
    private readonly repo: WrongNotesRepository,
    private readonly similar: SimilarFinderService,
    private readonly sr: SpacedRepetitionService,
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
    private readonly mathHelper: MathHelperService,
  ) {}

  getStats(userId: string) {
    return this.repo.aggregateStats(userId);
  }
  getRecent(userId: string, limit: number, lang: Lang = 'ko') {
    return this.repo.findRecent(userId, limit, lang);
  }
  list(userId: string, query: QueryWrongNotesDto, lang: Lang = 'ko') {
    return this.repo.list(userId, query, lang);
  }
  getDue(userId: string, limit?: number, lang: Lang = 'ko') {
    return this.repo.findDue(userId, limit, lang);
  }
  async getOne(userId: string, id: string, lang: Lang = 'ko') {
    const note = await this.repo.findOne(userId, id, lang);
    const similar = await this.similar.findSimilar(note.problemId, 5);
    return { ...note, similar };
  }
  async create(userId: string, dto: CreateWrongNoteDto) {
    const studentAnswer = dto.studentAnswer?.trim();
    if (!studentAnswer) return this.repo.create(userId, dto);

    const problem = await this.prisma.problem.findUnique({
      where: { id: dto.problemId },
      select: { id: true, body: true },
    });
    if (!problem) throw new NotFoundException('Problem not found');

    const evaluated = await this.mathHelper.evaluateWrongNoteAnswer(userId, {
      question: problem.body,
      studentAnswer,
    });
    if (!evaluated.shouldSave || !evaluated.response.answer) {
      return {
        id: null,
        savedWrongNote: false,
        message: 'The submitted answer was not marked wrong, so no wrong note was saved.',
        result: evaluated.response,
      };
    }

    const errorCodes = normalizeErrorCodes(evaluated.errorCodes, dto.errorType as ErrorType);
    const insight = [dto.insight?.trim(), evaluated.insight]
      .filter((value): value is string => !!value)
      .join(' ');
    const note = await this.prisma.wrongNote.upsert({
      where: { userId_problemId: { userId, problemId: dto.problemId } },
      update: {
        occurrences: { increment: 1 },
        errorType: errorTypeFromErrorCodes(errorCodes, dto.errorType as ErrorType),
        errorCodes,
        insight,
        insightJson: evaluated.response.stepwiseMarking as Prisma.InputJsonValue,
        status: NoteStatus.ANALYZING,
      },
      create: {
        userId,
        problemId: dto.problemId,
        errorType: errorTypeFromErrorCodes(errorCodes, dto.errorType as ErrorType),
        errorCodes,
        insight,
        insightJson: evaluated.response.stepwiseMarking as Prisma.InputJsonValue,
        status: NoteStatus.ANALYZING,
      },
      select: { id: true },
    });

    return {
      ...note,
      savedWrongNote: true,
      message: 'Wrong answer detected and saved to wrong notes for review.',
      result: evaluated.response,
    };
  }
  async uploadPhoto(
    userId: string,
    files: Express.Multer.File[],
    _lang: Lang = 'ko',
    dto: { classLevel?: number; question?: string; studentAnswer?: string } = {},
  ) {
    if (!files?.length) return { ok: false, message: 'file required' };
    const result = await this.mathHelper.ocrMarkWrongNote(userId, files, dto);
    return { ok: true, ...result };
  }
  async uploadPdf(
    userId: string,
    files: Express.Multer.File[],
    _lang: Lang = 'ko',
    dto: { classLevel?: number; question?: string; studentAnswer?: string } = {},
  ) {
    if (!files?.length) return { ok: false, message: 'file required' };
    const result = await this.mathHelper.ocrMarkWrongNote(userId, files, dto);
    return { ok: true, ...result };
  }

  async updateStatus(userId: string, id: string, status: string) {
    const updated = await this.repo.updateStatus(userId, id, status as any);
    if (status === 'MASTERED') {
      this.events.emit('wrong-note.mastered', { userId, problemId: updated.problemId });
    }
    return updated;
  }

  /**
   * SM-2 복습 처리.
   * 4단계 quality(AGAIN/HARD/GOOD/EASY) → SM-2 갱신.
   * 연속 EASY 3회 이상 시 자동 MASTERED 처리.
   */
  async review(userId: string, id: string, dto: ReviewWrongNoteDto) {
    const current = await this.prisma.wrongNote.findFirstOrThrow({
      where: { id, userId },
    });
    const q = SpacedRepetitionService.parseQuality(dto.quality);
    const sm2 = this.sr.apply(
      {
        easinessFactor: current.easinessFactor,
        repetitionCount: current.repetitionCount,
        intervalDays: current.intervalDays,
      },
      q,
    );

    const updated = await this.repo.applyReview(userId, id, sm2);

    // 자동 MASTERED: 연속 EASY 3회 + 간격 30일 이상이면 졸업
    if (q === 5 && updated.repetitionCount >= 3 && updated.intervalDays >= 30) {
      await this.repo.updateStatus(userId, id, 'MASTERED' as any);
      this.events.emit('wrong-note.mastered', { userId, problemId: updated.problemId });
    }

    return {
      id: updated.id,
      easinessFactor: Math.round(updated.easinessFactor * 100) / 100,
      repetitionCount: updated.repetitionCount,
      intervalDays: updated.intervalDays,
      nextReviewAt: updated.nextReviewAt?.toISOString() ?? null,
      lapsed: sm2.lapsed,
      autoMastered: q === 5 && updated.repetitionCount >= 3 && updated.intervalDays >= 30,
    };
  }
}
