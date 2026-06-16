import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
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

type ManualWrongNoteClassification = {
  questionText?: string;
  chapterCode?: string | null;
  classLevel?: number | null;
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
    ).catch((error) => {
      throw new ServiceUnavailableException(
        `AI classification failed. Please try again. ${
          error instanceof Error ? error.message : ""
        }`.trim(),
      );
    });
    if (!classification) {
      throw new ServiceUnavailableException(
        "AI classification failed. Please try again.",
      );
    }
    const lesson = await this.resolveManualClassificationLesson(
      userId,
      classification,
    );
    const classifiedQuestion = classification?.questionText?.trim();
    const classifiedConcept = await this.resolveManualClassificationConcept(
      classification,
    );
    const fallback = lesson?.unitId || classifiedConcept?.unitId
      ? null
      : await this.resolveManualProblemUnit(userId);
    const unitId = classifiedConcept?.unitId ?? lesson?.unitId ?? fallback!.unitId;
    const subUnitId = lesson?.unitId && lesson.unitId === unitId
      ? lesson.subUnitId ?? null
      : fallback?.subUnitId ?? null;
    const classifiedTopic =
      classifiedConcept?.name ?? classification.topic?.trim() ?? null;
    const sourceTitle = classifiedTopic
      ? `Self-added question · ${classifiedTopic}`
      : lesson?.titleEn
        ? `Self-added question · ${lesson.titleEn}`
        : "Self-added question";
    const imageUrl = image
      ? `data:${image.mimetype};base64,${image.buffer.toString("base64")}`
      : null;
    const problem = await this.prisma.problem.create({
      data: {
        source: sourceTitle,
        unitId,
        subUnitId,
        difficulty: Difficulty.MIDDLE,
        body: question || classifiedQuestion || "Question image attached.",
        concept: classifiedTopic,
        answer: answer || studentAnswer || "",
        imageUrl,
        difficultyLevel: this.normalizeDifficultyLevel(
          classification?.difficultyLevel,
        ),
        conceptLessonId: lesson?.id ?? null,
        concepts: classifiedConcept
          ? { create: [{ conceptId: classifiedConcept.id, weight: 1 }] }
          : undefined,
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
      message: classification.chapterCode
        ? "Self-added question saved. AI classified the unit only; no solving or marking was run."
        : "Self-added question saved. AI checked it, but could not confidently match a chapter.",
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

  private async resolveManualClassificationLesson(
    userId: string,
    classification: ManualWrongNoteClassification,
  ) {
    if (classification.chapterCode) {
      const lesson = await this.prisma.conceptLesson.findUnique({
        where: { chapterCode: classification.chapterCode },
        select: { id: true, unitId: true, subUnitId: true, titleEn: true },
      });
      if (lesson) return lesson;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { gradeLevel: true },
    });
    const topicText = classification.topic?.trim() ?? "";
    const queryText = topicText || classification.questionText?.trim() || "";
    const queryTokens = this.classificationTokens(queryText);
    if (queryTokens.length === 0) return null;

    const preferredClass = classification.classLevel
      ? `CLASS_${classification.classLevel}`
      : user?.gradeLevel ?? null;
    const lessons = await this.prisma.conceptLesson.findMany({
      select: {
        id: true,
        unitId: true,
        subUnitId: true,
        ncertClass: true,
        titleEn: true,
        titleKo: true,
        bigIdeaEn: true,
      },
    });

    let best:
      | { lesson: (typeof lessons)[number]; score: number }
      | null = null;
    for (const lesson of lessons) {
      const normalizedTopic = this.normalizeClassificationText(topicText);
      const normalizedTitle = this.normalizeClassificationText(lesson.titleEn);
      const haystackTokens = this.classificationTokens(
        [lesson.titleEn, lesson.titleKo, lesson.bigIdeaEn].join(" "),
      );
      const exactTitleScore =
        normalizedTopic &&
        (normalizedTopic.includes(normalizedTitle) ||
          normalizedTitle.includes(normalizedTopic))
          ? 10
          : 0;
      const baseScore =
        exactTitleScore +
        queryTokens.filter((token) => haystackTokens.includes(token)).length;
      const score =
        baseScore > 0 && preferredClass === lesson.ncertClass
          ? baseScore + 2
          : baseScore;
      if (score > (best?.score ?? 0)) best = { lesson, score };
    }

    return best && best.score >= (topicText ? 1 : 2) ? best.lesson : null;
  }

  private async resolveManualClassificationConcept(
    classification: ManualWrongNoteClassification,
  ) {
    const queryText = [classification.topic, classification.questionText]
      .filter((value): value is string => !!value?.trim())
      .join(" ");
    const queryTokens = this.classificationTokens(queryText);
    if (queryTokens.length === 0) return null;

    const concepts = await this.prisma.concept.findMany({
      select: { id: true, name: true, code: true, unitId: true },
    });

    let best: { concept: (typeof concepts)[number]; score: number } | null =
      null;
    const normalizedQuery = this.normalizeClassificationText(
      classification.topic ?? "",
    );
    for (const concept of concepts) {
      const normalizedName = this.normalizeClassificationText(concept.name);
      const exactScore =
        normalizedQuery &&
        (normalizedQuery.includes(normalizedName) ||
          normalizedName.includes(normalizedQuery))
          ? 20
          : 0;
      const conceptTokens = this.classificationTokens(
        [concept.name, concept.code].join(" "),
      );
      const score =
        exactScore +
        queryTokens.filter((token) => conceptTokens.includes(token)).length;
      if (score > (best?.score ?? 0)) best = { concept, score };
    }

    return best && best.score >= 2 && best.concept.unitId ? best.concept : null;
  }

  private classificationTokens(text: string) {
    const stopWords = new Set([
      "find",
      "given",
      "question",
      "solve",
      "value",
      "show",
      "prove",
      "example",
      "using",
      "which",
      "what",
      "where",
    ]);
    return Array.from(
      new Set(
        this.normalizeClassificationText(text)
          .concat(" ", this.classificationAliases(text))
          .split(/\s+/)
          .filter((token) => token.length >= 4 && !stopWords.has(token)),
      ),
    );
  }

  private classificationAliases(text: string) {
    const normalized = this.normalizeClassificationText(text);
    const aliases: string[] = [];
    if (
      normalized.includes("elevation") ||
      normalized.includes("depression") ||
      normalized.includes("height") ||
      normalized.includes("distance") ||
      normalized.includes("tangent")
    ) {
      aliases.push("angles elevation depression heights distances applications trigonometry height distance right triangle");
    }
    if (normalized.includes("inverse") && normalized.includes("trig")) {
      aliases.push("inverse trigonometric functions");
    }
    if (normalized.includes("matrix") || normalized.includes("matrices")) {
      aliases.push("matrices");
    }
    if (normalized.includes("determinant")) {
      aliases.push("determinants");
    }
    return aliases.join(" ");
  }

  private normalizeClassificationText(text: string) {
    return text.toLowerCase().replace(/[^a-z0-9가-힣]+/g, " ").trim();
  }

  private async classifyManualWrongNote(
    userId: string,
    question: string,
    image?: Express.Multer.File,
  ): Promise<ManualWrongNoteClassification | null> {
    return this.mathHelper.classifyQuestion(userId, {
      question,
      files: image ? [image] : [],
    });
  }

  private normalizeDifficultyLevel(value: number | null | undefined) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 3;
    return Math.min(5, Math.max(1, Math.round(n)));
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
