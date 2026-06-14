import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Difficulty, ErrorType, NoteStatus, Prisma } from "@prisma/client";
import { EventEmitter2 } from "@nestjs/event-emitter";
import { WrongNotesRepository } from "./wrong-notes.repository";
import { SimilarFinderService } from "./services/similar-finder.service";
import { SpacedRepetitionService } from "./services/spaced-repetition.service";
import { PrismaService } from "../../infrastructure/prisma/prisma.service";
import {
  CreateManualWrongNoteDto,
  CreateWrongNoteDto,
} from "./dto/create-wrong-note.dto";
import { QueryWrongNotesDto } from "./dto/query-wrong-notes.dto";
import { ReviewWrongNoteDto } from "./dto/review-wrong-note.dto";
import { Lang } from "../../common/i18n/current-lang.decorator";
import { MathHelperService } from "../math-helper/math-helper.service";
import {
  errorTypeFromErrorCodes,
  normalizeErrorCodes,
} from "../../common/utils/error-classification.util";
import { AiService } from "../../infrastructure/ai/ai.service";
import { NCERT_CHAPTERS } from "../../common/curriculum/ncert-chapters";

type ManualWrongNoteClassification = {
  questionText?: string;
  chapterCode?: string | null;
  topic?: string | null;
  difficultyLevel?: number | null;
  confidence?: number | null;
};

@Injectable()
export class WrongNotesService {
  constructor(
    private readonly repo: WrongNotesRepository,
    private readonly similar: SimilarFinderService,
    private readonly sr: SpacedRepetitionService,
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
    private readonly mathHelper: MathHelperService,
    private readonly ai: AiService,
  ) {}

  getStats(userId: string) {
    return this.repo.aggregateStats(userId);
  }
  getRecent(userId: string, limit: number, lang: Lang = "ko") {
    return this.repo.findRecent(userId, limit, lang);
  }
  list(userId: string, query: QueryWrongNotesDto, lang: Lang = "ko") {
    return this.repo.list(userId, query, lang);
  }
  getDue(userId: string, limit?: number, lang: Lang = "ko") {
    return this.repo.findDue(userId, limit, lang);
  }
  async getOne(userId: string, id: string, lang: Lang = "ko") {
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
    if (!problem) throw new NotFoundException("Problem not found");

    const evaluated = await this.mathHelper.evaluateWrongNoteAnswer(userId, {
      question: problem.body,
      studentAnswer,
    });
    if (!evaluated.shouldSave || !evaluated.response.answer) {
      return {
        id: null,
        savedWrongNote: false,
        message:
          "The submitted answer was not marked wrong, so no wrong note was saved.",
        result: evaluated.response,
      };
    }

    const errorCodes = normalizeErrorCodes(
      evaluated.errorCodes,
      dto.errorType as ErrorType,
    );
    const insight = [dto.insight?.trim(), evaluated.insight]
      .filter((value): value is string => !!value)
      .join(" ");
    const note = await this.prisma.wrongNote.upsert({
      where: { userId_problemId: { userId, problemId: dto.problemId } },
      update: {
        occurrences: { increment: 1 },
        errorType: errorTypeFromErrorCodes(
          errorCodes,
          dto.errorType as ErrorType,
        ),
        errorCodes,
        insight,
        insightJson: evaluated.response
          .stepwiseMarking as Prisma.InputJsonValue,
        status: NoteStatus.ANALYZING,
      },
      create: {
        userId,
        problemId: dto.problemId,
        errorType: errorTypeFromErrorCodes(
          errorCodes,
          dto.errorType as ErrorType,
        ),
        errorCodes,
        insight,
        insightJson: evaluated.response
          .stepwiseMarking as Prisma.InputJsonValue,
        status: NoteStatus.ANALYZING,
      },
      select: { id: true },
    });

    return {
      ...note,
      savedWrongNote: true,
      message: "Wrong answer detected and saved to wrong notes for review.",
      result: evaluated.response,
    };
  }

  async *createStream(
    userId: string,
    dto: CreateWrongNoteDto,
  ): AsyncGenerator<Record<string, unknown>> {
    const studentAnswer = dto.studentAnswer?.trim();
    if (!studentAnswer) {
      yield {
        type: "stage",
        node: "create_wrong_note",
        stage: "Creating wrong note without AI marking",
      };
      yield { type: "result", data: await this.repo.create(userId, dto) };
      return;
    }

    yield {
      type: "stage",
      node: "load_problem",
      stage: "Loading the selected problem",
    };
    const problem = await this.prisma.problem.findUnique({
      where: { id: dto.problemId },
      select: { id: true, body: true },
    });
    if (!problem) throw new NotFoundException("Problem not found");

    let evaluated: {
      response: any;
      shouldSave: boolean;
      errorCodes: any;
      insight: string;
    } | null = null;
    for await (const event of this.mathHelper.evaluateWrongNoteAnswerStream(
      userId,
      {
        question: problem.body,
        studentAnswer,
      },
    )) {
      if (event.type === "result") evaluated = event.data as any;
      else yield event;
    }

    if (!evaluated)
      throw new Error("Wrong-note marking stream ended without a result");
    if (!evaluated.shouldSave || !evaluated.response.answer) {
      yield {
        type: "result",
        data: {
          id: null,
          savedWrongNote: false,
          message:
            "The submitted answer was not marked wrong, so no wrong note was saved.",
          result: evaluated.response,
        },
      };
      return;
    }

    yield {
      type: "stage",
      node: "save_wrong_note",
      stage: "Saving wrong-note insight when an issue is found",
    };
    const errorCodes = normalizeErrorCodes(
      evaluated.errorCodes,
      dto.errorType as ErrorType,
    );
    const insight = [dto.insight?.trim(), evaluated.insight]
      .filter((value): value is string => !!value)
      .join(" ");
    const note = await this.prisma.wrongNote.upsert({
      where: { userId_problemId: { userId, problemId: dto.problemId } },
      update: {
        occurrences: { increment: 1 },
        errorType: errorTypeFromErrorCodes(
          errorCodes,
          dto.errorType as ErrorType,
        ),
        errorCodes,
        insight,
        insightJson: evaluated.response
          .stepwiseMarking as Prisma.InputJsonValue,
        status: NoteStatus.ANALYZING,
      },
      create: {
        userId,
        problemId: dto.problemId,
        errorType: errorTypeFromErrorCodes(
          errorCodes,
          dto.errorType as ErrorType,
        ),
        errorCodes,
        insight,
        insightJson: evaluated.response
          .stepwiseMarking as Prisma.InputJsonValue,
        status: NoteStatus.ANALYZING,
      },
      select: { id: true },
    });

    yield {
      type: "result",
      data: {
        ...note,
        savedWrongNote: true,
        message: "Wrong answer detected and saved to wrong notes for review.",
        result: evaluated.response,
      },
    };
  }

  async createManual(
    userId: string,
    dto: CreateManualWrongNoteDto,
    files: Express.Multer.File[] = [],
  ) {
    const question = dto.question?.trim() ?? "";
    const answer = dto.answer?.trim() ?? "";
    const studentAnswer = dto.studentAnswer?.trim() ?? "";
    const image = files.find((file) => file.mimetype?.startsWith("image/"));

    if (!question && !image) {
      throw new BadRequestException("Question text or image is required.");
    }

    const classification = await this.classifyManualWrongNote(
      userId,
      question,
      image,
    ).catch(() => null);
    const lesson = classification?.chapterCode
      ? await this.prisma.conceptLesson.findUnique({
          where: { chapterCode: classification.chapterCode },
          select: { id: true, unitId: true, subUnitId: true, titleEn: true },
        })
      : null;
    const fallback = lesson?.unitId
      ? null
      : await this.resolveManualProblemUnit(userId);
    const unitId = lesson?.unitId ?? fallback!.unitId;
    const subUnitId = lesson?.subUnitId ?? fallback!.subUnitId;
    const classifiedQuestion = classification?.questionText?.trim();
    const imageUrl = image
      ? `data:${image.mimetype};base64,${image.buffer.toString("base64")}`
      : null;
    const problem = await this.prisma.problem.create({
      data: {
        source: lesson?.titleEn
          ? `Self-added question · ${lesson.titleEn}`
          : "Self-added question",
        unitId,
        subUnitId,
        difficulty: Difficulty.MIDDLE,
        body: question || classifiedQuestion || "Question image attached.",
        concept: classification?.topic ?? null,
        answer: answer || studentAnswer || "",
        imageUrl,
        difficultyLevel: this.normalizeDifficultyLevel(
          classification?.difficultyLevel,
        ),
        conceptLessonId: lesson?.id ?? null,
      },
      select: { id: true },
    });

    const errorCodes = normalizeErrorCodes(
      undefined,
      dto.errorType as ErrorType,
    );
    const note = await this.prisma.wrongNote.create({
      data: {
        userId,
        problemId: problem.id,
        errorType: errorTypeFromErrorCodes(
          errorCodes,
          dto.errorType as ErrorType,
        ),
        errorCodes,
        insight: dto.insight?.trim() || "",
        status: NoteStatus.PENDING,
      },
      select: { id: true },
    });

    return {
      ...note,
      savedWrongNote: true,
      message: classification
        ? "Self-added question saved. AI classified the unit only; no solving or marking was run."
        : "Self-added question saved. No solving or marking was run.",
    };
  }
  async uploadPhoto(
    userId: string,
    files: Express.Multer.File[],
    _lang: Lang = "ko",
    dto: {
      classLevel?: number;
      question?: string;
      studentAnswer?: string;
    } = {},
  ) {
    if (!files?.length) return { ok: false, message: "file required" };
    const result = await this.mathHelper.ocrMarkWrongNote(userId, files, dto);
    return { ok: true, ...result };
  }
  async *uploadPhotoStream(
    userId: string,
    files: Express.Multer.File[],
    _lang: Lang = "ko",
    dto: {
      classLevel?: number;
      question?: string;
      studentAnswer?: string;
    } = {},
  ): AsyncGenerator<Record<string, unknown>> {
    if (!files?.length) {
      yield { type: "result", data: { ok: false, message: "file required" } };
      return;
    }
    for await (const event of this.mathHelper.ocrMarkWrongNoteStream(
      userId,
      files,
      dto,
    )) {
      if (event.type === "result")
        yield {
          type: "result",
          data: { ok: true, ...(event.data as Record<string, unknown>) },
        };
      else yield event;
    }
  }
  async uploadPdf(
    userId: string,
    files: Express.Multer.File[],
    _lang: Lang = "ko",
    dto: {
      classLevel?: number;
      question?: string;
      studentAnswer?: string;
    } = {},
  ) {
    if (!files?.length) return { ok: false, message: "file required" };
    const result = await this.mathHelper.ocrMarkWrongNote(userId, files, dto);
    return { ok: true, ...result };
  }
  async *uploadPdfStream(
    userId: string,
    files: Express.Multer.File[],
    _lang: Lang = "ko",
    dto: {
      classLevel?: number;
      question?: string;
      studentAnswer?: string;
    } = {},
  ): AsyncGenerator<Record<string, unknown>> {
    if (!files?.length) {
      yield { type: "result", data: { ok: false, message: "file required" } };
      return;
    }
    for await (const event of this.mathHelper.ocrMarkWrongNoteStream(
      userId,
      files,
      dto,
    )) {
      if (event.type === "result")
        yield {
          type: "result",
          data: { ok: true, ...(event.data as Record<string, unknown>) },
        };
      else yield event;
    }
  }

  async updateStatus(userId: string, id: string, status: string) {
    const updated = await this.repo.updateStatus(userId, id, status as any);
    if (status === "MASTERED") {
      this.events.emit("wrong-note.mastered", {
        userId,
        problemId: updated.problemId,
      });
    }
    return updated;
  }

  private async resolveManualProblemUnit(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { gradeLevel: true },
    });
    const fallbackUnit =
      (await this.prisma.unit.findFirst({
        where: user?.gradeLevel
          ? { gradeLevels: { has: user.gradeLevel } }
          : {},
        orderBy: { order: "asc" },
        select: {
          id: true,
          subUnits: {
            orderBy: { order: "asc" },
            take: 1,
            select: { id: true },
          },
        },
      })) ??
      (await this.prisma.unit.findFirst({
        orderBy: { order: "asc" },
        select: {
          id: true,
          subUnits: {
            orderBy: { order: "asc" },
            take: 1,
            select: { id: true },
          },
        },
      }));

    if (fallbackUnit)
      return {
        unitId: fallbackUnit.id,
        subUnitId: fallbackUnit.subUnits[0]?.id ?? null,
      };

    const unit = await this.prisma.unit.upsert({
      where: { name: "Self-added Questions" },
      update: {},
      create: {
        name: "Self-added Questions",
        order: 999,
        gradeLevels: user?.gradeLevel ? [user.gradeLevel] : [],
      },
      select: { id: true },
    });
    return { unitId: unit.id, subUnitId: null };
  }

  private async classifyManualWrongNote(
    userId: string,
    question: string,
    image?: Express.Multer.File,
  ): Promise<ManualWrongNoteClassification | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { gradeLevel: true },
    });
    const classNumber = this.classNumberFromGrade(user?.gradeLevel ?? null);
    const chapters = NCERT_CHAPTERS.filter(
      (chapter) =>
        !classNumber || chapter.ncertClass === `CLASS_${classNumber}`,
    )
      .map((chapter) => `${chapter.chapterCode}: ${chapter.titleEn}`)
      .join("\n");
    const res = await this.ai.generateText(
      {
        system: `You classify NCERT/CBSE math questions for a wrong-note library. Do not solve the question. Do not compute an answer. Do not grade the student's work. Return JSON only with this schema: {"questionText":"transcription if visible, else empty string","chapterCode":"one chapterCode from the list or null","topic":"short topic name","difficultyLevel":1-5,"confidence":0-1}. Available chapters:\n${chapters}`,
        prompt: question
          ? `Classify this question only. Do not solve it.\n\nQuestion:\n"""\n${question}\n"""`
          : "Classify this question image only. Transcribe visible question text if possible. Do not solve it.",
        imageBase64: image?.buffer.toString("base64"),
        imageMimeType: image?.mimetype,
        jsonObject: true,
        maxTokens: 500,
        temperature: 0,
      },
      { userId, allowStale: true },
    );
    const parsed = JSON.parse(res.text) as ManualWrongNoteClassification;
    const validChapter =
      parsed.chapterCode &&
      NCERT_CHAPTERS.some(
        (chapter) => chapter.chapterCode === parsed.chapterCode,
      )
        ? parsed.chapterCode
        : null;
    return { ...parsed, chapterCode: validChapter };
  }

  private normalizeDifficultyLevel(value: number | null | undefined) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 3;
    return Math.min(5, Math.max(1, Math.round(n)));
  }

  private classNumberFromGrade(gradeLevel: string | null) {
    const match = gradeLevel?.match(/CLASS_(\d+)/);
    return match ? Number(match[1]) : null;
  }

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
      await this.repo.updateStatus(userId, id, "MASTERED" as any);
      this.events.emit("wrong-note.mastered", {
        userId,
        problemId: updated.problemId,
      });
    }

    return {
      id: updated.id,
      easinessFactor: Math.round(updated.easinessFactor * 100) / 100,
      repetitionCount: updated.repetitionCount,
      intervalDays: updated.intervalDays,
      nextReviewAt: updated.nextReviewAt?.toISOString() ?? null,
      lapsed: sm2.lapsed,
      autoMastered:
        q === 5 && updated.repetitionCount >= 3 && updated.intervalDays >= 30,
    };
  }
}
