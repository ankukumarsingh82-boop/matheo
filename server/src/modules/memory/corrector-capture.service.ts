import { Injectable, Logger } from '@nestjs/common';
import { AnswerCopyKind, Prisma } from '@prisma/client';
import { ConceptResolverService } from '../../common/curriculum/concept-resolver.service';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { EvidenceService } from '../evidence/evidence.service';
import { versionedPayload, versionedMetadata } from './memory-payload.util';
import { wrapAnswerCopyMetadata } from './memory-capture.util';
import { LearningCaptureOrchestrator } from './learning-capture.orchestrator';

type CorrectorMarkResponse = {
  answer?: string;
  isStudentCorrect?: boolean | null;
  mistakeDiagnosis?: string | null;
  stepwiseMarking?: unknown;
  detected?: {
    conceptCodes?: string[];
    concepts?: string[];
    chapterCode?: string | null;
    chapter?: string | null;
    topic?: string | null;
    classLevel?: number | null;
  };
};

@Injectable()
export class CorrectorCaptureService {
  private readonly logger = new Logger(CorrectorCaptureService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orchestrator: LearningCaptureOrchestrator,
    private readonly evidence: EvidenceService,
    private readonly conceptResolver: ConceptResolverService,
    private readonly storage: StorageService,
  ) {}

  async afterCorrectorMark(input: {
    userId: string;
    problemId: string;
    attemptId: string;
    question: string;
    studentAnswer: string;
    response: CorrectorMarkResponse;
    classLevel?: number;
    files?: Express.Multer.File[];
    source?: 'live' | 'offline';
    ocrConfidence?: number | null;
    questionNumber?: string | number | null;
  }) {
    const source = input.source ?? 'live';
    const conceptIds = await this.resolveConceptIds(input);
    const errorCodes = this.inferErrorCodes(input.response);
    const lostMarks = this.hasLostStepMarks(input.response);
    const signal = this.evidence.inferSignal(
      input.response.isStudentCorrect === true,
      lostMarks,
      this.hasConceptualIssue(input.response),
    );

    await this.orchestrator.captureStudentLearningEvent({
      userId: input.userId,
      source: 'corrector',
      eventType: 'corrector.solution_uploaded',
      entityType: 'attempt',
      entityId: input.attemptId,
      rawPayload: versionedPayload('learningEventPayload', {
        source,
        problemId: input.problemId,
        fileCount: input.files?.length ?? 0,
        ocrConfidence: input.ocrConfidence ?? null,
        questionLength: input.question.length,
        workLength: input.studentAnswer.length,
        questionNumber: input.questionNumber ?? null,
      }),
      idempotencyKey: `corrector-upload:${input.attemptId}`,
    });

    const { event: markedEvent } = await this.orchestrator.captureStudentLearningEvent({
      userId: input.userId,
      source: 'corrector',
      eventType: 'corrector.marked',
      entityType: 'attempt',
      entityId: input.attemptId,
      conceptId: conceptIds[0] ?? null,
      rawPayload: versionedPayload('learningEventPayload', {
        isStudentCorrect: input.response.isStudentCorrect ?? null,
        conceptCodes: input.response.detected?.conceptCodes ?? [],
        errorCodes,
        lostMarks,
        mistakeDiagnosis: input.response.mistakeDiagnosis ?? null,
      }),
      structured: conceptIds.length
        ? {
            evidence: {
              userId: input.userId,
              conceptId: conceptIds[0],
              evidenceType: 'notebook_upload',
              signal,
              summary: this.buildSummary(input.response, signal),
              sourceEntityType: 'attempt',
              sourceEntityId: input.attemptId,
              metadata: versionedMetadata('correctorMarking', {
                stepwiseMarking: input.response.stepwiseMarking ?? null,
                mistakeDiagnosis: input.response.mistakeDiagnosis ?? null,
                isStudentCorrect: input.response.isStudentCorrect ?? null,
              }),
            },
            embedding: input.response.mistakeDiagnosis?.trim()
              ? {
                  content: input.response.mistakeDiagnosis.trim(),
                  chunkType: 'corrector_diagnosis',
                  conceptId: conceptIds[0] ?? null,
                }
              : undefined,
          }
        : undefined,
      idempotencyKey: `corrector-marked:${input.attemptId}`,
    });

    if (conceptIds.length > 1) {
      await this.evidence.writeForConcepts(input.userId, conceptIds.slice(1), {
        evidenceType: 'notebook_upload',
        signal,
        summary: this.buildSummary(input.response, signal),
        sourceEventId: markedEvent.id,
        sourceEntityType: 'attempt',
        sourceEntityId: input.attemptId,
        metadata: versionedMetadata('correctorMarking', {
          stepwiseMarking: input.response.stepwiseMarking ?? null,
          mistakeDiagnosis: input.response.mistakeDiagnosis ?? null,
          isStudentCorrect: input.response.isStudentCorrect ?? null,
        }),
      });
    }

    if (input.files?.length) {
      await this.persistAnswerCopies(
        input.userId,
        input.attemptId,
        input.files,
        input.studentAnswer,
        input.questionNumber ?? null,
      );
    }

    return { markedEventId: markedEvent.id };
  }

  async emitUploadStarted(userId: string, fileCount: number, source: 'live' | 'offline' = 'live') {
    return this.orchestrator.captureStudentLearningEvent({
      userId,
      source: 'corrector',
      eventType: 'corrector.upload_started',
      entityType: 'corrector_session',
      entityId: userId,
      rawPayload: versionedPayload('learningEventPayload', { fileCount, source }),
    });
  }

  private async resolveConceptIds(input: {
    userId: string;
    problemId: string;
    question: string;
    response: CorrectorMarkResponse;
    classLevel?: number;
  }) {
    const fromProblem = await this.prisma.problemConcept.findMany({
      where: { problemId: input.problemId },
      select: { conceptId: true },
    });
    if (fromProblem.length) return fromProblem.map((row) => row.conceptId);

    const detected = input.response.detected ?? {};
    const resolution = await this.conceptResolver.resolve({
      userId: input.userId,
      classLevel: input.classLevel ?? detected.classLevel ?? null,
      chapterCode: detected.chapterCode ?? null,
      chapter: detected.chapter ?? null,
      topic: detected.topic ?? null,
      concepts: detected.concepts ?? [],
      conceptCodes: detected.conceptCodes ?? [],
      question: input.question,
      answer: input.response.answer,
      stepwiseMarking: input.response.stepwiseMarking,
    });
    return resolution.concepts.map((concept) => concept.id);
  }

  private async persistAnswerCopies(
    userId: string,
    attemptId: string,
    files: Express.Multer.File[],
    ocrText: string,
    questionNumber: string | number | null,
  ) {
    for (const [index, file] of files.entries()) {
      const buffer = file.buffer ?? Buffer.alloc(0);
      const key = `corrector/${userId}/${attemptId}/${index + 1}-${file.originalname || 'upload'}`;
      const saved = buffer.length
        ? await this.storage.save(buffer, key, { contentType: file.mimetype })
        : { key, url: '', sizeBytes: 0 };

      const kind =
        file.mimetype === 'application/pdf'
          ? AnswerCopyKind.PDF
          : file.mimetype?.startsWith('image/')
            ? AnswerCopyKind.IMAGE
            : AnswerCopyKind.TEXT;

      await this.prisma.studentAnswerCopy.create({
        data: {
          attemptId,
          uploadedById: userId,
          kind,
          blobKey: saved.key,
          fileUrl: saved.url || null,
          fileName: file.originalname || null,
          mimeType: file.mimetype || null,
          sizeBytes: saved.sizeBytes || file.size || null,
          ocrText: index === 0 ? ocrText : null,
          textContent: index === 0 ? ocrText : null,
          metadata: wrapAnswerCopyMetadata({
            source: 'corrector',
            questionNumber: questionNumber != null ? String(questionNumber) : null,
          }) as Prisma.InputJsonValue,
        },
      });
    }
  }

  private buildSummary(response: CorrectorMarkResponse, signal: string) {
    if (signal === 'supports_mastery') {
      return 'Corrector upload: student answered correctly with strong step marks.';
    }
    if (response.mistakeDiagnosis?.trim()) {
      return `Corrector upload: ${response.mistakeDiagnosis.trim().slice(0, 180)}`;
    }
    return 'Corrector upload: student lost marks or answered incorrectly.';
  }

  private hasLostStepMarks(response: CorrectorMarkResponse): boolean {
    const marking = response.stepwiseMarking as { steps?: Array<{ awarded?: number; max?: number }> } | undefined;
    if (!marking?.steps?.length) return false;
    return marking.steps.some((step) => (step.awarded ?? 0) < (step.max ?? 0));
  }

  private hasConceptualIssue(response: CorrectorMarkResponse): boolean {
    const text = `${response.mistakeDiagnosis ?? ''}`.toLowerCase();
    return /concept|misunderstand|wrong approach|fundamental/.test(text);
  }

  private inferErrorCodes(response: CorrectorMarkResponse): string[] {
    if (this.hasConceptualIssue(response)) return ['CON'];
    if (this.hasLostStepMarks(response)) return ['LOGIC'];
    if (response.isStudentCorrect === false) return ['CALC'];
    return [];
  }
}
