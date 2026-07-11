import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  Difficulty,
  ErrorCode,
  ErrorType,
  NoteStatus,
  OfflineMathHelperRequestType,
  Prisma,
} from "@prisma/client";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { errorTypeFromErrorCodes } from "../../common/utils/error-classification.util";
import { PrismaService } from "../../infrastructure/prisma/prisma.service";
import { MathOcrService } from "../../infrastructure/math-ocr/math-ocr.service";
import { AttemptsService } from "../attempts/attempts.service";
import { ConceptResolverService } from "../../common/curriculum/concept-resolver.service";
import { CorrectorCaptureService } from "../memory/corrector-capture.service";
import { MemoryRetrievalService } from "../memory/memory-retrieval.service";
import { AddCustomQuestionDto, ChapterTestDto, EditAssessmentQuestionDto, WeeklyAssessmentDto } from "./dto/assessment.dto";
import { SolveMathHelperDto } from "./dto/solve-math-helper.dto";
import { TutorChatDto } from "./dto/tutor-chat.dto";

type DbStudentProfile = {
  weakConcepts: Array<Record<string, unknown>>;
  frequentUnits: Array<Record<string, unknown>>;
  recentWrongNotes: Array<Record<string, unknown>>;
  source: "database";
  conceptMasteries?: Array<Record<string, unknown>>;
  recentEvidence?: Array<Record<string, unknown>>;
  preferences?: Record<string, unknown>;
  recentSummaries?: string[];
};

type SolveHelperResponse = {
  detected?: {
    classLevel?: number;
    chapter?: string;
    topic?: string;
    chapterCode?: string | null;
    topicCode?: string | null;
    concepts?: string[];
    conceptCodes?: string[];
  };
  answer?: string;
  isStudentCorrect?: boolean | null;
  steps?: string[];
  explanation?: string;
  markingScheme?: Prisma.InputJsonValue;
  stepwiseMarking?: Prisma.InputJsonValue;
};

type TutorChatResponse = {
  text: string;
  sessionId?: string | null;
  raw: unknown;
};

type WrongNoteOcrMarkResponse = {
  ocr?: {
    text?: string;
    latex?: string | null;
    confidence?: number | null;
    source?: string;
  };
  extracted?: {
    question?: string;
    studentWork?: string | null;
    studentAnswer?: string | null;
    hasStudentWork?: boolean;
    confidence?: number;
  };
  result?: SolveHelperResponse;
  items?: WrongNoteOcrMarkItem[];
  savedWrongNote?: boolean;
  message?: string;
};

type WrongNoteOcrMarkItem = {
  index?: number;
  extracted?: WrongNoteOcrMarkResponse["extracted"];
  result?: SolveHelperResponse;
  savedWrongNote?: boolean;
  message?: string;
};

type OfflineSolveRequestPayload = {
  classLevel?: number;
  question: string;
  studentAnswer?: string;
};

type OfflineOcrRequestPayload = {
  classLevel?: number;
  studentAnswer?: string;
};

type OfflineStoredUpload = {
  path: string;
  originalName: string;
  mimeType: string;
  size: number;
};

const GRADE_TO_CLASS: Record<string, number> = {
  CLASS_7: 7,
  CLASS_8: 8,
  CLASS_9: 9,
  CLASS_10: 10,
  CLASS_11: 11,
  CLASS_12: 12,
  G_MIDDLE_1: 7,
  G_MIDDLE_2: 8,
  G_MIDDLE_3: 9,
  G_HIGH_1: 10,
  G_HIGH_2: 11,
  G_HIGH_3: 12,
};

@Injectable()
export class MathHelperService implements OnModuleInit {
  private readonly logger = new Logger(MathHelperService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly attempts: AttemptsService,
    private readonly mathOcr: MathOcrService,
    private readonly conceptResolver: ConceptResolverService,
    private readonly correctorCapture: CorrectorCaptureService,
    private readonly memoryRetrieval: MemoryRetrievalService,
  ) {}

  onModuleInit() {
    void this.recoverOfflineRequests();
  }

  async health() {
    return this.request("GET", "/health");
  }

  async chapters() {
    const lessons = await this.prisma.conceptLesson.findMany({
      select: {
        ncertClass: true,
        chapterNumber: true,
        chapterCode: true,
        titleEn: true,
        titleHi: true,
      },
      orderBy: [{ ncertClass: "asc" }, { chapterNumber: "asc" }],
    });

    return lessons.map((lesson) => ({
      classLevel: GRADE_TO_CLASS[lesson.ncertClass] ?? null,
      chapterNumber: lesson.chapterNumber,
      chapterCode: lesson.chapterCode,
      titleEn: lesson.titleEn,
      titleHi: lesson.titleHi,
    })).filter((lesson) => lesson.classLevel != null);
  }

  async solve(userId: string, dto: SolveMathHelperDto) {
    const [profile, classLevel] = await Promise.all([
      this.buildStudentProfile(userId),
      dto.classLevel
        ? Promise.resolve(dto.classLevel)
        : this.defaultClassLevel(userId),
    ]);

    const response = (await this.request(
      "POST",
      "/solve",
      this.withoutUndefined({
        classLevel: classLevel ?? 12,
        question: dto.question,
        studentAnswer: dto.studentAnswer,
        studentProfile: profile,
      }),
    )) as SolveHelperResponse;

    const savedWrongNote = await this.recordWrongSolveAttempt(
      userId,
      dto,
      response,
      classLevel,
    ).catch((err) => {
      this.logger.warn(
        `Could not record solved wrong answer: ${(err as Error).message}`,
      );
      return false;
    });

    this.primeTutorBot(userId, dto.question, response).catch((err) => {
      this.logger.warn(`Could not prime TutorBot context: ${(err as Error).message}`);
    });

    return { ...response, savedWrongNote };
  }

  async enqueueOfflineSolve(userId: string, dto: SolveMathHelperDto) {
    const request = await this.prisma.offlineMathHelperRequest.create({
      data: {
        userId,
        requestType: OfflineMathHelperRequestType.SOLVE,
        requestJson: this.jsonValue(this.withoutUndefined({
          classLevel: dto.classLevel,
          question: dto.question,
          studentAnswer: dto.studentAnswer,
        })),
      },
      select: { id: true, status: true },
    });
    this.startOfflineRequest(request.id);
    return request;
  }

  async enqueueOfflineOcrSolve(
    userId: string,
    files: Express.Multer.File[],
    dto: { classLevel?: number; studentAnswer?: string } = {},
  ) {
    if (!files.length) {
      throw new BadRequestException('At least one image or PDF is required for offline mode.');
    }

    const request = await this.prisma.offlineMathHelperRequest.create({
      data: {
        userId,
        requestType: OfflineMathHelperRequestType.OCR_SOLVE,
        requestJson: this.jsonValue(this.withoutUndefined({
          classLevel: dto.classLevel,
          studentAnswer: dto.studentAnswer,
        })),
      },
      select: { id: true, status: true },
    }).catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Could not create offline OCR request: ${message}`, error instanceof Error ? error.stack : undefined);
      throw new HttpException(
        { message: `Could not queue offline corrector request: ${message}` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    });

    try {
      const storedFiles = await this.persistOfflineUploads(request.id, files);
      await this.prisma.offlineMathHelperRequest.update({
        where: { id: request.id },
        data: { uploadFiles: this.jsonValue(storedFiles) },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Could not persist offline OCR upload ${request.id}: ${message}`, error instanceof Error ? error.stack : undefined);
      await this.prisma.offlineMathHelperRequest.delete({ where: { id: request.id } }).catch(() => undefined);
      if (error instanceof HttpException) throw error;
      throw new HttpException(
        { message: `Could not save offline corrector upload: ${message}` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    this.startOfflineRequest(request.id);
    return request;
  }

  async listOfflineRequests(userId: string) {
    const requests = await this.prisma.offlineMathHelperRequest.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }],
    });

    return requests.map((request) => {
      const payload = this.readOfflinePayload(request.requestJson);
      const uploads = this.readOfflineUploads(request.uploadFiles);
      return {
        id: request.id,
        requestType: request.requestType,
        status: request.status,
        classLevel: typeof payload.classLevel === 'number' ? payload.classLevel : null,
        question: typeof payload.question === 'string' ? payload.question : null,
        studentAnswer: typeof payload.studentAnswer === 'string' ? payload.studentAnswer : null,
        uploadCount: uploads.length,
        uploadNames: uploads.map((file) => file.originalName),
        result: request.resultJson as unknown,
        errorMessage: request.errorMessage,
        createdAt: request.createdAt,
        startedAt: request.startedAt,
        completedAt: request.completedAt,
        viewedAt: request.viewedAt,
      };
    });
  }

  async markOfflineRequestViewed(userId: string, requestId: string) {
    const request = await this.prisma.offlineMathHelperRequest.findFirst({
      where: { id: requestId, userId },
      select: { id: true, status: true, viewedAt: true },
    });

    if (!request) {
      throw new HttpException({ message: 'Offline request not found.' }, HttpStatus.NOT_FOUND);
    }
    if (request.status !== 'READY' && request.status !== 'FAILED') {
      throw new BadRequestException('Only completed offline requests can be marked as viewed.');
    }
    if (request.viewedAt) {
      return { id: request.id, viewedAt: request.viewedAt };
    }

    const updated = await this.prisma.offlineMathHelperRequest.update({
      where: { id: request.id },
      data: { viewedAt: new Date() },
      select: { id: true, viewedAt: true },
    });

    return updated;
  }

  async removeOfflineRequest(userId: string, requestId: string) {
    const request = await this.prisma.offlineMathHelperRequest.findFirst({
      where: { id: requestId, userId },
      select: { id: true, status: true },
    });

    if (!request) {
      throw new HttpException({ message: 'Offline request not found.' }, HttpStatus.NOT_FOUND);
    }
    if (request.status === 'QUEUED' || request.status === 'PROCESSING') {
      throw new BadRequestException('Wait for the offline request to finish before removing it.');
    }

    await this.prisma.offlineMathHelperRequest.delete({ where: { id: request.id } });
    await this.cleanupOfflineUploads(request.id);
    return { removed: true, id: request.id };
  }

  async classifyQuestion(
    userId: string,
    dto: { question?: string; files?: Express.Multer.File[] } = {},
  ) {
    if (dto.files?.length) {
      const [profile, classLevel] = await Promise.all([
        this.buildStudentProfile(userId),
        this.defaultClassLevel(userId),
      ]);
      const response = await this.requestOcrMark(dto.files, classLevel, profile, {
        question: dto.question,
      });
      const question =
        response.extracted?.question?.trim() ||
        response.ocr?.text?.trim() ||
        dto.question?.trim() ||
        "";
      return {
        questionText: question,
        classLevel: response.result?.detected?.classLevel ?? classLevel ?? null,
        chapterCode: response.result?.detected?.chapterCode ?? null,
        chapter: response.result?.detected?.chapter ?? null,
        topic:
          response.result?.detected?.topic ??
          response.result?.detected?.chapter ??
          null,
        conceptCodes: response.result?.detected?.conceptCodes ?? [],
        concepts: response.result?.detected?.concepts ?? [],
        difficultyLevel: 3,
        confidence: response.result?.detected?.chapterCode ? 0.8 : 0,
      };
    }

    const question = dto.question?.trim() ?? "";
    if (!question) {
      throw new HttpException(
        { message: "Question text or a readable image is required." },
        HttpStatus.BAD_REQUEST,
      );
    }

    const response = await this.solve(userId, { question });
    return {
      questionText: question,
      classLevel: response.detected?.classLevel ?? null,
      chapterCode: response.detected?.chapterCode ?? null,
      chapter: response.detected?.chapter ?? null,
      topic: response.detected?.topic ?? response.detected?.chapter ?? null,
      conceptCodes: response.detected?.conceptCodes ?? [],
      concepts: response.detected?.concepts ?? [],
      difficultyLevel: 3,
      confidence: response.detected?.chapterCode ? 0.8 : 0,
    };
  }

  private startOfflineRequest(requestId: string) {
    setImmediate(() => {
      this.processOfflineRequest(requestId).catch((error) => {
        this.logger.error(
          `Offline math-helper request ${requestId} crashed: ${error instanceof Error ? error.message : String(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      });
    });
  }

  private async recoverOfflineRequests() {
    const staleBefore = new Date(Date.now() - 15 * 60 * 1000);
    await this.prisma.offlineMathHelperRequest.updateMany({
      where: {
        status: 'PROCESSING',
        OR: [{ startedAt: null }, { startedAt: { lt: staleBefore } }],
      },
      data: { status: 'QUEUED' },
    });

    const queued = await this.prisma.offlineMathHelperRequest.findMany({
      where: { status: 'QUEUED' },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!queued.length) return;

    const concurrency = Math.max(
      1,
      Number(process.env.OFFLINE_RECOVERY_CONCURRENCY ?? 3) || 3,
    );
    this.logger.log(
      `Recovering ${queued.length} offline math-helper request(s) (concurrency=${concurrency})`,
    );

    let index = 0;
    const runners = Array.from({ length: Math.min(concurrency, queued.length) }, async () => {
      while (index < queued.length) {
        const current = queued[index];
        index += 1;
        try {
          await this.processOfflineRequest(current.id);
        } catch (error) {
          this.logger.error(
            `Offline math-helper recovery failed for ${current.id}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    });
    await Promise.all(runners);
  }

  private async processOfflineRequest(requestId: string) {
    const claim = await this.prisma.offlineMathHelperRequest.updateMany({
      where: { id: requestId, status: 'QUEUED' },
      data: {
        status: 'PROCESSING',
        startedAt: new Date(),
        completedAt: null,
        errorMessage: null,
      },
    });
    if (!claim.count) return;

    const request = await this.prisma.offlineMathHelperRequest.findUnique({ where: { id: requestId } });
    if (!request) return;

    try {
      let result: unknown;
      if (request.requestType === OfflineMathHelperRequestType.SOLVE) {
        result = await this.solve(request.userId, this.readOfflineSolvePayload(request.requestJson));
      } else {
        const files = await this.loadOfflineUploads(this.readOfflineUploads(request.uploadFiles));
        result = await this.ocrSolve(
          request.userId,
          files,
          this.readOfflineOcrPayload(request.requestJson),
          { source: 'offline' },
        );
      }

      await this.prisma.offlineMathHelperRequest.update({
        where: { id: request.id },
        data: {
          status: 'READY',
          resultJson: this.jsonValue(result),
          completedAt: new Date(),
          errorMessage: null,
        },
      });
      await this.cleanupOfflineUploads(request.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.prisma.offlineMathHelperRequest.update({
        where: { id: request.id },
        data: {
          status: 'FAILED',
          completedAt: new Date(),
          errorMessage: message.slice(0, 4000),
        },
      });
      await this.cleanupOfflineUploads(request.id);
      throw error;
    }
  }

  private async persistOfflineUploads(requestId: string, files: Express.Multer.File[]): Promise<OfflineStoredUpload[]> {
    const dir = await this.ensureOfflineRequestDir(requestId);

    return Promise.all(files.map(async (file, index) => {
      const safeName = `${index + 1}-${this.sanitizeFileName(file.originalname || 'upload.bin')}`;
      const fullPath = path.join(dir, safeName);
      const buffer = file.buffer ?? (file.path ? await fs.readFile(file.path) : null);
      if (!buffer) {
        throw new BadRequestException(`Could not read uploaded file ${file.originalname || index + 1}.`);
      }
      await fs.writeFile(fullPath, buffer);
      return {
        path: fullPath,
        originalName: file.originalname || safeName,
        mimeType: file.mimetype,
        size: file.size ?? buffer.length,
      };
    }));
  }

  private async loadOfflineUploads(files: OfflineStoredUpload[]): Promise<Express.Multer.File[]> {
    if (!files.length) {
      throw new BadRequestException('Offline OCR request has no uploaded files to process.');
    }

    return Promise.all(files.map(async (file) => {
      const buffer = await fs.readFile(file.path);
      return {
        fieldname: 'file',
        originalname: file.originalName,
        encoding: '7bit',
        mimetype: file.mimeType,
        size: file.size,
        buffer,
        destination: '',
        filename: path.basename(file.path),
        path: file.path,
        stream: undefined as never,
      } as Express.Multer.File;
    }));
  }

  private async cleanupOfflineUploads(requestId: string) {
    const dirs = new Set([
      this.offlineRequestDir(requestId, this.preferredOfflineBaseDir()),
      this.offlineRequestDir(requestId, this.fallbackOfflineBaseDir()),
    ]);
    await Promise.all([...dirs].map((dir) => fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)));
  }

  private offlineRequestDir(requestId: string, baseDir: string) {
    return path.resolve(process.cwd(), baseDir, 'offline-math-helper', requestId);
  }

  private preferredOfflineBaseDir() {
    return process.env.STORAGE_LOCAL_DIR
      ?? this.config.get<string>('storage.localDir')
      ?? './uploads';
  }

  private fallbackOfflineBaseDir() {
    return path.join(os.tmpdir(), 'mathema-uploads');
  }

  private async ensureOfflineRequestDir(requestId: string) {
    const primary = this.offlineRequestDir(requestId, this.preferredOfflineBaseDir());
    try {
      await fs.mkdir(primary, { recursive: true });
      return primary;
    } catch (error) {
      const code = typeof error === 'object' && error && 'code' in error ? String((error as { code?: unknown }).code) : '';
      if (code !== 'EACCES' && code !== 'EROFS') throw error;
      const fallback = this.offlineRequestDir(requestId, this.fallbackOfflineBaseDir());
      await fs.mkdir(fallback, { recursive: true });
      this.logger.warn(`Offline uploads fell back from ${primary} to ${fallback}`);
      return fallback;
    }
  }

  private sanitizeFileName(name: string) {
    return name.replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  private readOfflinePayload(value: Prisma.JsonValue | null | undefined) {
    return (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  }

  private readOfflineSolvePayload(value: Prisma.JsonValue | null | undefined): SolveMathHelperDto {
    const payload = this.readOfflinePayload(value) as OfflineSolveRequestPayload;
    return {
      classLevel: typeof payload.classLevel === 'number' ? payload.classLevel : undefined,
      question: typeof payload.question === 'string' ? payload.question : '',
      studentAnswer: typeof payload.studentAnswer === 'string' ? payload.studentAnswer : undefined,
    };
  }

  private readOfflineOcrPayload(value: Prisma.JsonValue | null | undefined) {
    const payload = this.readOfflinePayload(value) as OfflineOcrRequestPayload;
    return {
      classLevel: typeof payload.classLevel === 'number' ? payload.classLevel : undefined,
      studentAnswer: typeof payload.studentAnswer === 'string' ? payload.studentAnswer : undefined,
    };
  }

  private readOfflineUploads(value: Prisma.JsonValue | null | undefined): OfflineStoredUpload[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const candidate = item as Record<string, unknown>;
      if (
        typeof candidate.path !== 'string'
        || typeof candidate.originalName !== 'string'
        || typeof candidate.mimeType !== 'string'
        || typeof candidate.size !== 'number'
      ) {
        return [];
      }
      return [{
        path: candidate.path,
        originalName: candidate.originalName,
        mimeType: candidate.mimeType,
        size: candidate.size,
      } satisfies OfflineStoredUpload];
    });
  }

  async tutorChat(userId: string, dto: TutorChatDto): Promise<TutorChatResponse> {
    const profile = await this.buildStudentProfile(userId);
    const content = this.buildTutorPrompt(dto.message, dto.question, dto.solveResult, profile);
    return this.callDeepTutor(content, dto.sessionId);
  }

  async *solveStream(
    userId: string,
    dto: SolveMathHelperDto,
  ): AsyncGenerator<Record<string, unknown>> {
    yield {
      type: "stage",
      node: "build_student_profile",
      stage: "Loading student profile for the AI workflow",
    };
    const [profile, classLevel] = await Promise.all([
      this.buildStudentProfile(userId),
      dto.classLevel
        ? Promise.resolve(dto.classLevel)
        : this.defaultClassLevel(userId),
    ]);

    let response: SolveHelperResponse | null = null;
    for await (const event of this.requestStream(
      "/solve/stream",
      this.withoutUndefined({
        classLevel: classLevel ?? 12,
        question: dto.question,
        studentAnswer: dto.studentAnswer,
        studentProfile: profile,
      }),
    )) {
      if (event?.type === "result") {
        response = event.data as SolveHelperResponse;
      } else {
        yield event;
      }
    }

    if (!response)
      throw new HttpException(
        { message: "Solver stream ended without a result" },
        HttpStatus.BAD_GATEWAY,
      );

    yield {
      type: "stage",
      node: "record_wrong_note",
      stage: "Backend: saving wrong-note insight when needed",
    };
    const savedWrongNote = await this.recordWrongSolveAttempt(
      userId,
      dto,
      response,
      classLevel,
    ).catch((err) => {
      this.logger.warn(
        `Could not record solved wrong answer: ${(err as Error).message}`,
      );
      return false;
    });

    this.primeTutorBot(userId, dto.question, response).catch((err) => {
      this.logger.warn(`Could not prime TutorBot context: ${(err as Error).message}`);
    });

    yield { type: "result", data: { ...response, savedWrongNote } };
  }

  /** OCR + stepwise marking for a known question (no wrong-note persistence). */
  async ocrMarkKnownQuestion(
    userId: string,
    files: Express.Multer.File[],
    dto: {
      classLevel?: number;
      question: string;
      studentAnswer?: string;
    },
  ) {
    const [profile, classLevel] = await Promise.all([
      this.buildStudentProfile(userId),
      dto.classLevel
        ? Promise.resolve(dto.classLevel)
        : this.defaultClassLevel(userId),
    ]);

    const response = await this.requestOcrMark(files, classLevel, profile, {
      question: dto.question,
      studentAnswer: dto.studentAnswer,
    });
    if (!response.result) {
      throw new HttpException(
        { message: "Could not read a solution from the uploaded files." },
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    return {
      response: response.result,
      extracted: response.extracted,
      errorCodes: this.errorCodesForResponse(response.result),
      ocr: response.ocr,
    };
  }

  async evaluateWrongNoteAnswer(userId: string, dto: SolveMathHelperDto) {
    const [profile, classLevel] = await Promise.all([
      this.buildStudentProfile(userId),
      dto.classLevel
        ? Promise.resolve(dto.classLevel)
        : this.defaultClassLevel(userId),
    ]);

    const response = (await this.request(
      "POST",
      "/solve",
      this.withoutUndefined({
        classLevel: classLevel ?? 12,
        question: dto.question,
        studentAnswer: dto.studentAnswer,
        studentProfile: profile,
      }),
    )) as SolveHelperResponse;

    return {
      response,
      shouldSave: this.shouldSaveWrongNote(response),
      errorCodes: this.errorCodesForResponse(response),
      insight: this.stepMarkingInsight(response),
    };
  }

  async *evaluateWrongNoteAnswerStream(
    userId: string,
    dto: SolveMathHelperDto,
  ): AsyncGenerator<Record<string, unknown>> {
    yield {
      type: "stage",
      node: "build_student_profile",
      stage: "Backend: loading student profile for wrong-note marking",
    };
    const [profile, classLevel] = await Promise.all([
      this.buildStudentProfile(userId),
      dto.classLevel
        ? Promise.resolve(dto.classLevel)
        : this.defaultClassLevel(userId),
    ]);

    let response: SolveHelperResponse | null = null;
    for await (const event of this.requestStream(
      "/solve/stream",
      this.withoutUndefined({
        classLevel: classLevel ?? 12,
        question: dto.question,
        studentAnswer: dto.studentAnswer,
        studentProfile: profile,
      }),
    )) {
      if (event?.type === "result") {
        response = event.data as SolveHelperResponse;
      } else {
        yield event;
      }
    }

    if (!response)
      throw new HttpException(
        { message: "Solver stream ended without a result" },
        HttpStatus.BAD_GATEWAY,
      );
    yield {
      type: "result",
      data: {
        response,
        shouldSave: this.shouldSaveWrongNote(response),
        errorCodes: this.errorCodesForResponse(response),
        insight: this.stepMarkingInsight(response),
      },
    };
  }

  async ocrSolve(
    userId: string,
    files: Express.Multer.File[],
    dto: Omit<SolveMathHelperDto, "question">,
    options: { source?: 'live' | 'offline' } = {},
  ) {
    await this.correctorCapture.emitUploadStarted(
      userId,
      files.length,
      options.source ?? 'live',
    );
    const [profile, classLevel] = await Promise.all([
      this.buildStudentProfile(userId),
      dto.classLevel
        ? Promise.resolve(dto.classLevel)
        : this.defaultClassLevel(userId),
    ]);
    const response = await this.requestOcrMark(files, classLevel, profile, {
      studentAnswer: dto.studentAnswer,
    });
    const ocr = response.ocr ?? {};
    const captureOpts = {
      files,
      source: options.source ?? 'live' as const,
      ocrConfidence: ocr.confidence ?? null,
    };
    const decoratedItems = response.items?.length
      ? await Promise.all(
          response.items.map((item) =>
            this.decorateOcrMarkedItem(userId, item, classLevel, {
              studentAnswer: dto.studentAnswer,
            }, captureOpts),
          ),
        )
      : undefined;
    const savedWrongNote = decoratedItems?.length
      ? decoratedItems.some((item) => item.savedWrongNote)
      : await this.recordOcrMarkedAttempt(
          userId,
          response,
          classLevel,
          {
            studentAnswer: dto.studentAnswer,
          },
          captureOpts,
        );
    return {
      extractedText: ocr.text ?? "",
      latex: ocr.latex ?? null,
      confidence: ocr.confidence ?? null,
      source: ocr.source ?? "azure-openai",
      extracted: response.extracted,
      result: response.result,
      items: decoratedItems,
      savedWrongNote,
      message: this.ocrMarkMessage(
        response.result,
        response.extracted,
        savedWrongNote,
      ),
    };
  }

  async *ocrSolveStream(
    userId: string,
    files: Express.Multer.File[],
    dto: Omit<SolveMathHelperDto, "question">,
  ): AsyncGenerator<Record<string, unknown>> {
    let response: WrongNoteOcrMarkResponse | null = null;
    for await (const event of this.ocrMarkWrongNoteStream(userId, files, {
      classLevel: dto.classLevel,
      studentAnswer: dto.studentAnswer,
    })) {
      if (event.type === "result")
        response = event.data as WrongNoteOcrMarkResponse;
      else yield event;
    }
    if (!response)
      throw new HttpException(
        { message: "OCR solver stream ended without a result" },
        HttpStatus.BAD_GATEWAY,
      );
    const ocr = response.ocr ?? {};
    yield {
      type: "result",
      data: {
        extractedText: ocr.text ?? "",
        latex: ocr.latex ?? null,
        confidence: ocr.confidence ?? null,
        source: ocr.source ?? "azure-openai",
        extracted: response.extracted,
        result: response.result,
        items: response.items,
        savedWrongNote: response.savedWrongNote,
        message: response.message,
      },
    };
  }

  async ocrMarkWrongNote(
    userId: string,
    files: Express.Multer.File[],
    dto: {
      classLevel?: number;
      question?: string;
      studentAnswer?: string;
    } = {},
  ) {
    await this.correctorCapture.emitUploadStarted(userId, files.length, 'live');
    const [profile, classLevel] = await Promise.all([
      this.buildStudentProfile(userId),
      dto.classLevel
        ? Promise.resolve(dto.classLevel)
        : this.defaultClassLevel(userId),
    ]);

    const response = await this.requestOcrMark(files, classLevel, profile, dto);
    const captureOpts = { files, source: 'live' as const, ocrConfidence: response.ocr?.confidence ?? null };
    const decoratedItems = response.items?.length
      ? await Promise.all(
          response.items.map((item) =>
            this.decorateOcrMarkedItem(userId, item, classLevel, dto, captureOpts),
          ),
        )
      : undefined;
    const savedWrongNote = decoratedItems?.length
      ? decoratedItems.some((item) => item.savedWrongNote)
      : await this.recordOcrMarkedAttempt(
          userId,
          response,
          classLevel,
          dto,
          captureOpts,
        );
    return {
      ...response,
      items: decoratedItems,
      savedWrongNote,
      message: this.ocrMarkMessage(
        response.result,
        response.extracted,
        savedWrongNote,
      ),
    };
  }

  async *ocrMarkWrongNoteStream(
    userId: string,
    files: Express.Multer.File[],
    dto: {
      classLevel?: number;
      question?: string;
      studentAnswer?: string;
    } = {},
  ): AsyncGenerator<Record<string, unknown>> {
    yield {
      type: "stage",
      node: "upload_started",
      stage: "Backend: recording corrector upload",
    };
    await this.correctorCapture.emitUploadStarted(userId, files.length, 'live');
    yield {
      type: "stage",
      node: "build_student_profile",
      stage: "Backend: loading student profile for OCR marking",
    };
    const [profile, classLevel] = await Promise.all([
      this.buildStudentProfile(userId),
      dto.classLevel
        ? Promise.resolve(dto.classLevel)
        : this.defaultClassLevel(userId),
    ]);

    const form = this.buildOcrMarkForm(files, classLevel, profile, dto);
    const captureOpts: {
      files: Express.Multer.File[];
      source: 'live';
      ocrConfidence?: number | null;
    } = { files, source: 'live' };
    let response: WrongNoteOcrMarkResponse | null = null;
    const streamedItems: WrongNoteOcrMarkItem[] = [];
    for await (const event of this.requestFormStream(
      "/wrong-notes/ocr-mark/stream",
      form,
    )) {
      if (event?.type === "result") {
        response = event.data as WrongNoteOcrMarkResponse;
      } else if (event?.type === "item_result") {
        const item = await this.decorateOcrMarkedItem(
          userId,
          event.data as WrongNoteOcrMarkItem,
          classLevel,
          dto,
          captureOpts,
        );
        streamedItems.push(item);
        yield { type: "item_result", data: item };
      } else {
        yield event;
      }
    }

    if (!response)
      throw new HttpException(
        { message: "OCR solver stream ended without a result" },
        HttpStatus.BAD_GATEWAY,
      );

    yield {
      type: "stage",
      node: "record_wrong_note",
      stage: "Backend: saving wrong-note feedback when needed",
    };
    const finalItems = await this.mergeOcrMarkedItems(
      userId,
      response.items,
      streamedItems,
      classLevel,
      dto,
      captureOpts,
    );
    if (response.ocr?.confidence != null) {
      captureOpts.ocrConfidence = response.ocr.confidence;
    }
    const savedWrongNote = finalItems?.length
      ? finalItems.some((item) => item.savedWrongNote)
      : await this.recordOcrMarkedAttempt(
          userId,
          response,
          classLevel,
          dto,
          captureOpts,
        );
    yield {
      type: "result",
      data: {
        ...response,
        items: finalItems,
        savedWrongNote,
        message: this.ocrMarkMessage(
          response.result,
          response.extracted,
          savedWrongNote,
        ),
      },
    };
  }

  private async decorateOcrMarkedItem(
    userId: string,
    item: WrongNoteOcrMarkItem,
    classLevel?: number,
    fallback: { question?: string; studentAnswer?: string } = {},
    captureOpts: {
      files?: Express.Multer.File[];
      source?: 'live' | 'offline';
      ocrConfidence?: number | null;
    } = {},
  ): Promise<WrongNoteOcrMarkItem> {
    const response: WrongNoteOcrMarkResponse = {
      extracted: item.extracted,
      result: item.result,
    };
    const savedWrongNote = await this.recordOcrMarkedAttempt(
      userId,
      response,
      classLevel,
      fallback,
      captureOpts,
    );
    return {
      ...item,
      savedWrongNote,
      message: this.ocrMarkMessage(item.result, item.extracted, savedWrongNote),
    };
  }

  private async mergeOcrMarkedItems(
    userId: string,
    finalItems: WrongNoteOcrMarkItem[] | undefined,
    streamedItems: WrongNoteOcrMarkItem[],
    classLevel?: number,
    fallback: { question?: string; studentAnswer?: string } = {},
    captureOpts: {
      files?: Express.Multer.File[];
      source?: 'live' | 'offline';
      ocrConfidence?: number | null;
    } = {},
  ): Promise<WrongNoteOcrMarkItem[] | undefined> {
    const merged = new Map<string, WrongNoteOcrMarkItem>();
    for (const item of streamedItems) {
      merged.set(this.ocrMarkedItemKey(item), item);
    }

    for (const item of finalItems ?? []) {
      const key = this.ocrMarkedItemKey(item);
      if (!merged.has(key)) {
        merged.set(
          key,
          item.savedWrongNote === undefined
            ? await this.decorateOcrMarkedItem(userId, item, classLevel, fallback, captureOpts)
            : item,
        );
      }
    }

    const items = [...merged.values()].sort(
      (a, b) => (a.index ?? 0) - (b.index ?? 0),
    );
    return items.length ? items : undefined;
  }

  private ocrMarkedItemKey(item: WrongNoteOcrMarkItem): string {
    if (item.index !== undefined) return `index:${item.index}`;
    return `question:${item.extracted?.question ?? ""}`;
  }

  private async requestOcrMark(
    files: Express.Multer.File[],
    classLevel: number | undefined,
    profile: DbStudentProfile,
    dto: { question?: string; studentAnswer?: string } = {},
  ): Promise<WrongNoteOcrMarkResponse> {
    const form = this.buildOcrMarkForm(files, classLevel, profile, dto);

    return this.requestForm(
      "/wrong-notes/ocr-mark",
      form,
    ) as Promise<WrongNoteOcrMarkResponse>;
  }

  private buildOcrMarkForm(
    files: Express.Multer.File[],
    classLevel: number | undefined,
    profile: DbStudentProfile,
    dto: { question?: string; studentAnswer?: string } = {},
  ) {
    const form = new FormData();
    for (const file of files) {
      form.append(
        "file",
        new Blob([file.buffer], { type: file.mimetype }),
        file.originalname || "wrong-note.png",
      );
    }
    form.append("classLevel", String(classLevel ?? 12));
    form.append("studentProfileJson", JSON.stringify(profile));
    if (dto.question) form.append("question", dto.question);
    if (dto.studentAnswer) form.append("studentAnswer", dto.studentAnswer);
    return form;
  }

  private async recordOcrMarkedAttempt(
    userId: string,
    response: WrongNoteOcrMarkResponse,
    classLevel?: number,
    fallback: { question?: string; studentAnswer?: string } = {},
    captureOpts: {
      files?: Express.Multer.File[];
      source?: 'live' | 'offline';
      ocrConfidence?: number | null;
    } = {},
  ): Promise<boolean> {
    const result = response.result;
    const extracted = response.extracted;
    const question = (extracted?.question ?? fallback.question)?.trim();
    const submittedAnswer = (
      extracted?.studentWork ??
      extracted?.studentAnswer ??
      fallback.studentAnswer
    )?.trim();
    if (!result || !question || !submittedAnswer || !result.answer) return false;

    const problemId = await this.createPracticeProblem(
      userId,
      question,
      result,
      classLevel,
    );
    if (!problemId) return false;

    const errorCodes = this.errorCodesForResponse(result);
    const isCorrect =
      result.isStudentCorrect === true &&
      !this.hasLostStepMarks(result) &&
      !this.hasConceptualIssue(result);

    const attempt = await this.attempts.create(userId, {
      problemId,
      answer: submittedAnswer,
      durationSec: 1,
      context: "PRACTICE",
      isCorrectOverride: isCorrect,
      errorCodesOverride: errorCodes,
    });

    let savedWrongNote = false;
    if (this.shouldSaveWrongNote(result)) {
      const insight = this.stepMarkingInsight(result);
      await this.prisma.wrongNote.upsert({
        where: { userId_problemId: { userId, problemId } },
        update: {
          errorType: errorTypeFromErrorCodes(errorCodes, ErrorType.OTHER),
          errorCodes,
          insight,
          insightJson: result.stepwiseMarking as Prisma.InputJsonValue,
          status: NoteStatus.ANALYZING,
        },
        create: {
          userId,
          problemId,
          errorType: errorTypeFromErrorCodes(errorCodes, ErrorType.OTHER),
          errorCodes,
          insight,
          insightJson: result.stepwiseMarking as Prisma.InputJsonValue,
          status: NoteStatus.ANALYZING,
        },
      });
      savedWrongNote = true;
    }

    await this.correctorCapture.afterCorrectorMark({
      userId,
      problemId,
      attemptId: attempt.id,
      question,
      studentAnswer: submittedAnswer,
      response: result,
      classLevel,
      files: captureOpts.files,
      source: captureOpts.source ?? 'live',
      ocrConfidence: captureOpts.ocrConfidence ?? response.ocr?.confidence ?? null,
    }).catch((err) => {
      this.logger.warn(
        `Could not capture corrector memory: ${(err as Error).message}`,
      );
    });

    return savedWrongNote;
  }

  private async extractFiles(files: Express.Multer.File[]) {
    const parts = await Promise.all(
      files.map((file) => this.mathOcr.extract(file)),
    );
    const confidences = parts
      .map((part) => part.confidence)
      .filter((value): value is number => typeof value === "number");
    return {
      text: parts
        .map((part, index) => `File ${index + 1}:\n${part.text}`)
        .join("\n\n"),
      latex: parts.map((part) => part.latex ?? part.text).join("\n\n"),
      confidence: confidences.length ? Math.min(...confidences) : null,
      source: "azure-openai" as const,
    };
  }

  async chapterTest(userId: string, dto: ChapterTestDto) {
    const [profile, classLevel] = await Promise.all([
      this.buildStudentProfile(userId),
      dto.classLevel
        ? Promise.resolve(dto.classLevel)
        : this.defaultClassLevel(userId),
    ]);

    return this.request(
      "POST",
      "/assessments/chapter-test",
      this.withoutUndefined({
        classLevel: classLevel ?? 12,
        chapterCode: dto.chapterCode,
        chapter: dto.chapter,
        questionCount: dto.questionCount,
        difficulty: dto.difficulty,
        questionType: dto.questionType,
        studentProfile: profile,
      }),
    );
  }

  async weekly(userId: string, dto: WeeklyAssessmentDto) {
    const [profile, classLevel] = await Promise.all([
      this.buildStudentProfile(userId),
      dto.classLevel
        ? Promise.resolve(dto.classLevel)
        : this.defaultClassLevel(userId),
    ]);

    return this.request(
      "POST",
      "/assessments/weekly",
      this.withoutUndefined({
        classLevel,
        questionCount: dto.questionCount,
        difficulty: dto.difficulty,
        questionType: dto.questionType,
        studentProfile: profile,
      }),
    );
  }

  async editAssessmentQuestion(userId: string, dto: EditAssessmentQuestionDto) {
    const question = dto.question;
    const instruction = dto.instruction.trim();
    const body = typeof question.body === "string" ? question.body.trim() : "";
    if (!body) {
      throw new HttpException({ message: "question.body is required" }, HttpStatus.BAD_REQUEST);
    }
    if (!instruction) {
      throw new HttpException({ message: "instruction is required" }, HttpStatus.BAD_REQUEST);
    }
    return this.request(
      "POST",
      "/assessments/question-edit",
      this.withoutUndefined({ userId, question, instruction }),
    );
  }

  async customPaper(userId: string) {
    const paper = await this.defaultCustomPaper(userId);
    const items = await this.prisma.customQuestionPaperItem.findMany({
      where: { paperId: paper.id },
      orderBy: { createdAt: "asc" },
    });

    const durationMinutes = items.reduce(
      (total, item) => total + Math.max(1, Math.ceil(item.estimatedTimeSec / 60)),
      0,
    );

    return {
      id: paper.id,
      title: paper.title,
      questionCount: items.length,
      durationMinutes,
      createdAt: paper.createdAt,
      updatedAt: paper.updatedAt,
      questions: items.map((item) => ({
        id: item.id,
        addedAt: item.createdAt,
        sourceAssessment: item.sourceAssessment,
        sourceType: item.sourceType,
        question: item.questionJson,
      })),
    };
  }

  async addCustomQuestion(userId: string, dto: AddCustomQuestionDto) {
    const paper = await this.defaultCustomPaper(userId);
    const question = dto.question;
    const body = typeof question.body === "string" ? question.body.trim() : "";
    if (!body) {
      throw new HttpException({ message: "question.body is required" }, HttpStatus.BAD_REQUEST);
    }

    const sourceQuestionId = typeof question.questionId === "string" && question.questionId.trim()
      ? question.questionId.trim()
      : null;
    if (sourceQuestionId) {
      const existing = await this.prisma.customQuestionPaperItem.findFirst({
        where: { paperId: paper.id, sourceQuestionId },
        select: { id: true },
      });
      if (existing) return { added: false, reason: "already_added", paperId: paper.id, itemId: existing.id };
    }

    const item = await this.prisma.customQuestionPaperItem.create({
      data: {
        paperId: paper.id,
        sourceQuestionId,
        source: typeof question.source === "string" ? question.source : null,
        sourceAssessment: dto.assessmentTitle ?? null,
        sourceType: dto.sourceType ?? null,
        classLevel: typeof question.classLevel === "number" ? question.classLevel : null,
        chapterCode: typeof question.chapterCode === "string" ? question.chapterCode : null,
        topicCode: typeof question.topicCode === "string" ? question.topicCode : null,
        questionType: typeof question.questionType === "string" ? question.questionType : null,
        difficultyTag: typeof question.difficultyTag === "string" ? question.difficultyTag : null,
        difficultyLevel: typeof question.difficultyLevel === "number" ? question.difficultyLevel : null,
        estimatedTimeSec: typeof question.estimatedTimeSec === "number" ? Math.max(30, Math.round(question.estimatedTimeSec)) : 120,
        body,
        answer: typeof question.answer === "string" ? question.answer : null,
        options: Array.isArray(question.options) ? this.jsonValue(question.options) : Prisma.JsonNull,
        hints: Array.isArray(question.hints) ? this.jsonValue(question.hints) : Prisma.JsonNull,
        conceptCodes: Array.isArray(question.conceptCodes) ? question.conceptCodes.filter((value): value is string => typeof value === "string") : [],
        solution: question.solution && typeof question.solution === "object" ? this.jsonValue(question.solution) : Prisma.JsonNull,
        questionJson: this.jsonValue(question),
      },
    });
    await this.prisma.customQuestionPaper.update({ where: { id: paper.id }, data: { updatedAt: new Date() } });

    return { added: true, paperId: paper.id, itemId: item.id };
  }

  async clearCustomPaper(userId: string) {
    const paper = await this.defaultCustomPaper(userId);
    const result = await this.prisma.customQuestionPaperItem.deleteMany({
      where: { paperId: paper.id },
    });
    await this.prisma.customQuestionPaper.update({
      where: { id: paper.id },
      data: { updatedAt: new Date() },
    });

    return { cleared: true, paperId: paper.id, deletedCount: result.count };
  }

  private defaultCustomPaper(userId: string) {
    return this.prisma.customQuestionPaper.upsert({
      where: { userId_title: { userId, title: "Custom Question Paper" } },
      update: {},
      create: { userId, title: "Custom Question Paper" },
    });
  }

  private jsonValue(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }

  private async request(method: "GET" | "POST", path: string, body?: unknown) {
    const baseUrl = (
      this.config.get<string>("mathHelper.url") ?? "http://127.0.0.1:8020"
    ).replace(/\/$/, "");
    const timeoutMs = this.config.get<number>("mathHelper.timeoutMs") ?? 120000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      const text = await res.text();
      const payload = this.parseJson(text);
      if (!res.ok) {
        const detail = this.formatRemoteError(
          payload?.detail ?? payload?.message ?? (text || res.statusText),
        );
        throw new HttpException(
          { message: `Solver failed: ${detail}` },
          res.status,
        );
      }
      return payload;
    } catch (err) {
      if (err instanceof HttpException) throw err;
      const message = err instanceof Error ? err.message : String(err);
      const name = err instanceof Error ? err.name : "Error";
      this.logger.warn(
        `Math helper ${method} ${path} failed at ${baseUrl}: ${name}: ${message}`,
      );
      if (name === "AbortError") {
        throw new HttpException(
          {
            message: `Solver timed out after ${Math.round(timeoutMs / 1000)} seconds. Try fewer/smaller images or retry.`,
          },
          HttpStatus.GATEWAY_TIMEOUT,
        );
      }
      throw new HttpException(
        { message: `Solver request failed: ${name}: ${message}` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private async requestForm(path: string, form: FormData) {
    const baseUrl = (
      this.config.get<string>("mathHelper.url") ?? "http://127.0.0.1:8020"
    ).replace(/\/$/, "");
    const timeoutMs = this.config.get<number>("mathHelper.timeoutMs") ?? 120000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(`${baseUrl}${path}`, {
        method: "POST",
        body: form,
        signal: controller.signal,
      });

      const text = await res.text();
      const payload = this.parseJson(text);
      if (!res.ok) {
        const detail = this.formatRemoteError(
          payload?.detail ?? payload?.message ?? (text || res.statusText),
        );
        throw new HttpException(
          { message: `Solver failed: ${detail}` },
          res.status,
        );
      }
      return payload;
    } catch (err) {
      if (err instanceof HttpException) throw err;
      const message = err instanceof Error ? err.message : String(err);
      const name = err instanceof Error ? err.name : "Error";
      this.logger.warn(
        `Math helper POST ${path} failed at ${baseUrl}: ${name}: ${message}`,
      );
      if (name === "AbortError") {
        throw new HttpException(
          {
            message: `Solver timed out after ${Math.round(timeoutMs / 1000)} seconds. Try fewer/smaller images or retry.`,
          },
          HttpStatus.GATEWAY_TIMEOUT,
        );
      }
      throw new HttpException(
        { message: `Solver request failed: ${name}: ${message}` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private requestStream(path: string, body: unknown) {
    return this.fetchNdjsonStream(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  private requestFormStream(path: string, form: FormData) {
    return this.fetchNdjsonStream(path, { method: "POST", body: form });
  }

  private async primeTutorBot(
    userId: string,
    question: string,
    response: SolveHelperResponse,
  ): Promise<void> {
    if (!this.config.get<string>("mathHelper.deepTutorUrl")) return;
    const profile = await this.buildStudentProfile(userId);
    const content = this.buildTutorPrompt(
      "Store this solved question as the current tutoring context. Do not reteach it now; use it if the student asks a follow-up doubt.",
      question,
      response as Record<string, unknown>,
      profile,
    );
    await this.callDeepTutor(content);
  }

  private buildTutorPrompt(
    studentMessage: string,
    question: string,
    solveResult: Record<string, unknown>,
    profile: DbStudentProfile,
  ): string {
    const safeSolveResult = JSON.stringify(solveResult).slice(0, 12000);
    const safeProfile = JSON.stringify(profile).slice(0, 6000);
    return [
      "You are the follow-up tutor for a student using Mathema.",
      "The canonical solution below was produced by Mathema's LangGraph solver. Treat it as the source of truth; do not contradict it unless there is an obvious mathematical error.",
      "Help the student clear doubts using hints, simpler explanations, checks for understanding, and short examples. Do not solve a brand-new unrelated problem from scratch.",
      "",
      "Student follow-up:",
      studentMessage,
      "",
      "Original question:",
      question,
      "",
      "Canonical solver result JSON:",
      safeSolveResult,
      "",
      "Student profile JSON:",
      safeProfile,
    ].join("\n");
  }

  private async callDeepTutor(content: string, sessionId?: string | null): Promise<TutorChatResponse> {
    const baseUrl = (this.config.get<string>("mathHelper.deepTutorUrl") ?? "").replace(/\/$/, "");
    const partnerId = this.config.get<string>("mathHelper.deepTutorPartnerId") ?? "my-math-tutor";
    if (!baseUrl) {
      throw new HttpException(
        { message: "DeepTutor is not configured. Set DEEPTUTOR_URL to enable tutor chat." },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const timeoutMs = this.config.get<number>("mathHelper.deepTutorTimeoutMs") ?? 120000;
    const token = this.config.get<string>("mathHelper.deepTutorToken") ?? "";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}/api/v1/partners/${encodeURIComponent(partnerId)}/chat`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          content,
          session_id: sessionId ?? null,
          chat_id: null,
          attachments: [],
        }),
        signal: controller.signal,
      });
      const text = await res.text();
      const payload = this.parseJson(text) ?? text;
      if (!res.ok) {
        throw new HttpException(
          { message: `TutorBot failed: ${this.formatRemoteError(payload)}` },
          res.status,
        );
      }
      return {
        text: this.extractTutorText(payload),
        sessionId: this.extractTutorSessionId(payload),
        raw: payload,
      };
    } catch (err) {
      if (err instanceof HttpException) throw err;
      const name = err instanceof Error ? err.name : "Error";
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`DeepTutor request failed at ${baseUrl}: ${name}: ${message}`);
      throw new HttpException(
        { message: name === "AbortError" ? "TutorBot timed out. Please retry." : `TutorBot unavailable: ${message}` },
        name === "AbortError" ? HttpStatus.GATEWAY_TIMEOUT : HttpStatus.SERVICE_UNAVAILABLE,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private extractTutorText(payload: unknown): string {
    if (typeof payload === "string") return payload;
    if (!payload || typeof payload !== "object") return "";
    const obj = payload as Record<string, any>;
    const candidates = [
      obj.text,
      obj.content,
      obj.message,
      obj.response,
      obj.answer,
      obj.data?.text,
      obj.data?.content,
      obj.data?.message,
      obj.data?.response,
      obj.result?.text,
      obj.result?.content,
      obj.result?.message,
    ];
    const found = candidates.find((value) => typeof value === "string" && value.trim());
    return found ?? JSON.stringify(payload);
  }

  private extractTutorSessionId(payload: unknown): string | null {
    if (!payload || typeof payload !== "object") return null;
    const obj = payload as Record<string, any>;
    const candidates = [obj.session_id, obj.sessionId, obj.data?.session_id, obj.data?.sessionId, obj.metadata?.session_id];
    return candidates.find((value) => typeof value === "string" && value.trim()) ?? null;
  }

  private async *fetchNdjsonStream(
    path: string,
    init: RequestInit,
  ): AsyncGenerator<any> {
    const baseUrl = (
      this.config.get<string>("mathHelper.url") ?? "http://127.0.0.1:8020"
    ).replace(/\/$/, "");
    const timeoutMs = this.config.get<number>("mathHelper.timeoutMs") ?? 120000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(`${baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const text = await res.text();
        const payload = this.parseJson(text);
        const detail = this.formatRemoteError(
          payload?.detail ?? payload?.message ?? (text || res.statusText),
        );
        throw new HttpException(
          { message: `Solver failed: ${detail}` },
          res.status,
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed) yield JSON.parse(trimmed);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) yield JSON.parse(buffer.trim());
    } catch (err) {
      if (err instanceof HttpException) throw err;
      const message = err instanceof Error ? err.message : String(err);
      const name = err instanceof Error ? err.name : "Error";
      this.logger.warn(
        `Math helper stream ${path} failed at ${baseUrl}: ${name}: ${message}`,
      );
      if (name === "AbortError") {
        throw new HttpException(
          {
            message: `Solver timed out after ${Math.round(timeoutMs / 1000)} seconds. Try fewer/smaller images or retry.`,
          },
          HttpStatus.GATEWAY_TIMEOUT,
        );
      }
      throw new HttpException(
        { message: `Solver stream failed: ${name}: ${message}` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  private async defaultClassLevel(userId: string): Promise<number | undefined> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { gradeLevel: true },
    });
    return user?.gradeLevel ? GRADE_TO_CLASS[user.gradeLevel] : 12;
  }

  private async buildStudentProfile(userId: string): Promise<DbStudentProfile> {
    const [legacy, memory] = await Promise.all([
      this.buildLegacyStudentProfile(userId),
      this.memoryRetrieval.buildStudentProfile(userId).catch(() => null),
    ]);

    if (!memory) return legacy;

    return {
      ...legacy,
      conceptMasteries: memory.conceptMasteries,
      recentEvidence: memory.recentEvidence,
      preferences: memory.preferences,
      recentSummaries: memory.recentSummaries,
      weakConcepts:
        legacy.weakConcepts.length > 0
          ? legacy.weakConcepts
          : memory.weakConcepts,
    };
  }

  private async buildLegacyStudentProfile(userId: string): Promise<DbStudentProfile> {
    const [weakTrajectories, weakUnitSnapshots, recentAttempts, recentWrongNotes] =
      await Promise.all([
        this.prisma.masteryTrajectory.findMany({
          where: { userId, masteryScore: { lt: 70 } },
          orderBy: [{ masteryScore: "asc" }, { evidenceCount: "desc" }],
          take: 5,
          include: { concept: { select: { code: true, name: true } } },
        }),
        this.prisma.masterySnapshot.findMany({
          where: { userId, samples: { gte: 3 } },
          orderBy: { score: "asc" },
          take: 3,
          include: {
            unit: {
              select: {
                name: true,
                concepts: { select: { code: true, name: true } },
              },
            },
          },
        }),
        this.prisma.attempt.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
          take: 300,
          select: {
            isCorrect: true,
            problem: {
              select: {
                unit: { select: { name: true } },
                conceptLesson: { select: { chapterCode: true, titleEn: true } },
              },
            },
          },
        }),
        this.prisma.wrongNote.findMany({
          where: { userId, status: { not: "MASTERED" } },
          orderBy: { updatedAt: "desc" },
          take: 5,
          include: {
            problem: {
              select: {
                body: true,
                answer: true,
                unit: {
                  select: {
                    name: true,
                    concepts: { select: { code: true, name: true } },
                  },
                },
                conceptLesson: { select: { chapterCode: true } },
                concepts: { include: { concept: { select: { code: true, name: true } } } },
              },
            },
          },
        }),
      ]);

    const frequent = new Map<
      string,
      {
        unit: string;
        attempts: number;
        correct: number;
        wrong: number;
        label?: string;
      }
    >();
    for (const attempt of recentAttempts) {
      const key =
        attempt.problem.conceptLesson?.chapterCode ?? attempt.problem.unit.name;
      const cur = frequent.get(key) ?? {
        unit: key,
        label:
          attempt.problem.conceptLesson?.titleEn ?? attempt.problem.unit.name,
        attempts: 0,
        correct: 0,
        wrong: 0,
      };
      cur.attempts += 1;
      if (attempt.isCorrect) cur.correct += 1;
      else cur.wrong += 1;
      frequent.set(key, cur);
    }

    const weakConcepts = new Map<string, Record<string, unknown>>();
    for (const trajectory of weakTrajectories) {
      weakConcepts.set(trajectory.concept.code, {
        conceptCode: trajectory.concept.code,
        conceptName: trajectory.concept.name,
        masteryScore: trajectory.masteryScore,
        attempts: trajectory.evidenceCount,
        recentAccuracy: trajectory.recentAccuracy,
        wrong: Math.max(
          0,
          Math.round(trajectory.evidenceCount * (1 - trajectory.recentAccuracy)),
        ),
        source: "concept-mastery",
      });
    }

    for (const note of recentWrongNotes) {
      const directConcepts = note.problem.concepts.map((pc) => pc.concept);
      const fallbackConcepts = note.problem.unit.concepts;
      const concepts = directConcepts.length ? directConcepts : fallbackConcepts;
      for (const concept of concepts) {
        if (weakConcepts.has(concept.code)) continue;
        weakConcepts.set(concept.code, {
          conceptCode: concept.code,
          conceptName: concept.name,
          masteryScore: 0,
          attempts: note.occurrences,
          recentAccuracy: 0,
          wrong: note.occurrences,
          source: "wrong-note-library",
          unit: note.problem.unit.name,
        });
      }
    }

    for (const snapshot of weakUnitSnapshots) {
      for (const concept of snapshot.unit.concepts) {
        if (weakConcepts.has(concept.code)) continue;
        weakConcepts.set(concept.code, {
          conceptCode: concept.code,
          conceptName: concept.name,
          masteryScore: snapshot.score,
          attempts: snapshot.samples,
          recentAccuracy: snapshot.score / 100,
          wrong: Math.max(0, Math.round(snapshot.samples * (1 - snapshot.score / 100))),
          source: "unit-mastery",
          unit: snapshot.unit.name,
        });
      }
    }

    return {
      source: "database",
      weakConcepts: Array.from(weakConcepts.values()).slice(0, 12),
      frequentUnits: Array.from(frequent.values())
        .sort((a, b) => b.attempts - a.attempts)
        .slice(0, 5),
      recentWrongNotes: recentWrongNotes.map((note) => ({
        createdAt: note.createdAt.toISOString(),
        question: note.problem.body,
        correctAnswer: note.problem.answer,
        mistakeDiagnosis: note.insight || note.errorType,
        chapterCode: note.problem.conceptLesson?.chapterCode ?? null,
        conceptCodes: note.problem.concepts.map((pc) => pc.concept.code),
        occurrences: note.occurrences,
      })),
    };
  }

  private withoutUndefined<T extends Record<string, unknown>>(value: T): T {
    return Object.fromEntries(
      Object.entries(value).filter(([, v]) => v !== undefined),
    ) as T;
  }

  private parseJson(text: string): any {
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  private formatRemoteError(value: unknown): string {
    if (value == null) return "unknown error";
    if (typeof value === "string") return value;
    if (Array.isArray(value)) {
      return value.map((item) => this.formatRemoteError(item)).join("; ");
    }
    if (typeof value === "object") {
      const obj = value as Record<string, unknown>;
      const loc = Array.isArray(obj.loc) ? obj.loc.join(".") : null;
      const msg = typeof obj.msg === "string" ? obj.msg : null;
      const type = typeof obj.type === "string" ? obj.type : null;
      if (msg) return [loc, msg, type].filter(Boolean).join(": ");
      try {
        return JSON.stringify(obj);
      } catch {
        return String(value);
      }
    }
    return String(value);
  }

  private async recordWrongSolveAttempt(
    userId: string,
    dto: SolveMathHelperDto,
    response: SolveHelperResponse,
    classLevel?: number,
  ): Promise<boolean> {
    if (
      !dto.studentAnswer ||
      !this.shouldSaveWrongNote(response) ||
      !response.answer
    )
      return false;

    const problemId = await this.createPracticeProblem(
      userId,
      dto.question,
      response,
      classLevel,
    );
    if (!problemId) return false;

    await this.attempts.create(userId, {
      problemId,
      answer: dto.studentAnswer,
      durationSec: 1,
      context: "PRACTICE",
    });

    const insight = this.stepMarkingInsight(response);
    const errorCodes = this.errorCodesForResponse(response);
    await this.prisma.wrongNote.upsert({
      where: { userId_problemId: { userId, problemId } },
      update: {
        errorType: errorTypeFromErrorCodes(errorCodes, ErrorType.OTHER),
        errorCodes,
        insight,
        insightJson: response.stepwiseMarking as Prisma.InputJsonValue,
        status: NoteStatus.ANALYZING,
      },
      create: {
        userId,
        problemId,
        errorType: errorTypeFromErrorCodes(errorCodes, ErrorType.OTHER),
        errorCodes,
        insight,
        insightJson: response.stepwiseMarking as Prisma.InputJsonValue,
        status: NoteStatus.ANALYZING,
      },
    });

    return true;
  }

  private async createPracticeProblem(
    userId: string,
    question: string,
    response: SolveHelperResponse,
    classLevel?: number,
  ): Promise<string | null> {
    const answer = response.answer;
    if (!answer) return null;

    const detected = response.detected ?? {};
    const [user, resolution] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { gradeLevel: true },
      }),
      this.conceptResolver.resolve({
        userId,
        classLevel: classLevel ?? detected.classLevel ?? null,
        chapterCode: detected.chapterCode ?? null,
        chapter: detected.chapter ?? null,
        topic: detected.topic ?? null,
        concepts: detected.concepts ?? [],
        conceptCodes: detected.conceptCodes ?? [],
        question,
        answer: response.answer,
        explanation: response.explanation,
        steps: response.steps,
        markingScheme: response.markingScheme,
        stepwiseMarking: response.stepwiseMarking,
      }),
    ]);

    let unitId = resolution.unitId;
    let subUnitId = resolution.subUnitId;

    if (!unitId) {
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
      unitId = fallbackUnit?.id ?? null;
      subUnitId = fallbackUnit?.subUnits[0]?.id ?? null;
    }

    if (!unitId) {
      const fallbackUnit = await this.prisma.unit.upsert({
        where: { name: "Uploaded Problems" },
        update: {},
        create: {
          name: "Uploaded Problems",
          order: 999,
          gradeLevels: user?.gradeLevel ? [user.gradeLevel] : [],
        },
        select: { id: true },
      });
      unitId = fallbackUnit?.id ?? null;
    }

    if (!unitId) {
      this.logger.warn("No unit available to record math-helper wrong answer.");
      return null;
    }

    const detectedConceptText =
      [detected.chapter, detected.topic].filter(Boolean).join(" · ") || null;
    const conceptText = resolution.conceptText ?? detectedConceptText;
    const linkedConcepts = resolution.concepts;
    const problem = await this.prisma.problem.create({
      data: {
        source: `AI Solve · Class ${classLevel ?? detected.classLevel ?? "?"}`,
        unitId,
        subUnitId,
        difficulty: Difficulty.MIDDLE,
        body: question,
        concept: conceptText,
        answer,
        difficultyLevel: 3,
        expectedSolutionSteps:
          response.steps ||
          response.stepwiseMarking ||
          response.markingScheme ||
          response.explanation
            ? {
                steps: response.steps,
                explanation: response.explanation,
                markingScheme: response.markingScheme,
                stepwiseMarking: response.stepwiseMarking,
              }
            : undefined,
        conceptLessonId: resolution.lesson?.id ?? null,
        concepts:
          linkedConcepts.length > 0
            ? {
                create: linkedConcepts.map((concept) => ({
                  conceptId: concept.id,
                  weight: 1,
                })),
              }
            : undefined,
      },
      select: { id: true },
    });

    return problem.id;
  }

  private hasLostStepMarks(response: SolveHelperResponse): boolean {
    const marking = response.stepwiseMarking as
      | { totalMarks?: unknown; awardedMarks?: unknown }
      | null
      | undefined;
    const total =
      typeof marking?.totalMarks === "number" ? marking.totalMarks : null;
    const awarded =
      typeof marking?.awardedMarks === "number" ? marking.awardedMarks : null;
    return total !== null && awarded !== null && awarded < total;
  }

  private hasConceptualIssue(response: SolveHelperResponse): boolean {
    const marking = response.stepwiseMarking as
      | { hasConceptualError?: unknown }
      | null
      | undefined;
    return marking?.hasConceptualError === true;
  }

  private shouldSaveWrongNote(response: SolveHelperResponse): boolean {
    if (this.isCompleteStepwiseAnswer(response)) return false;
    return (
      response.isStudentCorrect === false ||
      this.hasLostStepMarks(response) ||
      this.hasConceptualIssue(response)
    );
  }

  private errorCodesForResponse(response: SolveHelperResponse): ErrorCode[] {
    if (this.hasConceptualIssue(response)) return [ErrorCode.CON];
    if (this.hasLostStepMarks(response)) return [ErrorCode.LOGIC];
    if (response.isStudentCorrect === false) return [ErrorCode.CALC];
    return [ErrorCode.OTHER];
  }

  private ocrMarkMessage(
    response: SolveHelperResponse | undefined,
    extracted: WrongNoteOcrMarkResponse["extracted"],
    savedWrongNote: boolean,
  ): string {
    if (savedWrongNote) {
      if (response?.isStudentCorrect === false)
        return "Issue detected and saved to wrong notes for review.";
      return "Incomplete or missing marking steps detected and saved to wrong notes for review.";
    }
    if (!extracted?.hasStudentWork) {
      return "No student working was detected, so I solved it as a reference question. No wrong note was saved.";
    }
    if (this.isCompleteStepwiseAnswer(response)) {
      return "Well done. All required steps are present.";
    }
    if (response?.isStudentCorrect === true) {
      return "Final answer looks correct. Review the step feedback for any presentation improvements.";
    }
    return "Analysis complete.";
  }

  private isCompleteStepwiseAnswer(
    response: SolveHelperResponse | undefined,
  ): boolean {
    const marking = response?.stepwiseMarking as
      | {
          isComplete?: unknown;
          totalMarks?: unknown;
          awardedMarks?: unknown;
          missingSteps?: unknown;
        }
      | null
      | undefined;
    if (marking?.isComplete === true) return true;
    const total =
      typeof marking?.totalMarks === "number" ? marking.totalMarks : null;
    const awarded =
      typeof marking?.awardedMarks === "number" ? marking.awardedMarks : null;
    const missing = Array.isArray(marking?.missingSteps)
      ? marking.missingSteps
      : [];
    return (
      total !== null &&
      awarded !== null &&
      awarded >= total &&
      missing.length === 0
    );
  }

  private stepMarkingInsight(response: SolveHelperResponse): string {
    const marking = response.stepwiseMarking as
      | {
          overallFeedback?: unknown;
          improvementFocus?: unknown;
          missingSteps?: unknown;
        }
      | null
      | undefined;
    const missing =
      Array.isArray(marking?.missingSteps) && marking.missingSteps.length > 0
        ? ` Missing steps: ${marking.missingSteps.map(String).join("; ")}`
        : "";
    return (
      [marking?.overallFeedback, marking?.improvementFocus]
        .filter(
          (v): v is string => typeof v === "string" && v.trim().length > 0,
        )
        .join(" ") + missing
    );
  }
}
