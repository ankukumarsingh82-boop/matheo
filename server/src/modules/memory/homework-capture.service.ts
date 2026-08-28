import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  ErrorType,
  GradeLevel,
  Prisma,
  SessionContext,
} from '@prisma/client';
import {
  EVIDENCE_PROMPT_VERSION,
  EVIDENCE_SCHEMA_VERSION,
  HOMEWORK_EVIDENCE_TYPES,
} from '../../common/constants/evidence-dimensions.constants';
import { MEMORY_SCHEMA_VERSIONS } from '../../common/constants/memory-schema.constants';
import { ConceptResolverService } from '../../common/curriculum/concept-resolver.service';
import { errorTypeFromErrorCodes } from '../../common/utils/error-classification.util';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { difficultyFromLevel } from '../../common/utils/assessment.util';
import { LearningCaptureOrchestrator } from './learning-capture.orchestrator';
import {
  ATTEMPT_OBSERVATION_SCHEMA,
  homeworkEvidenceSignal,
  wrapAnswerCopyMetadata,
} from './memory-capture.util';
import { versionedPayload } from './memory-payload.util';
import {
  buildHomeworkEvidenceObservations,
  deriveBehavioralFromSubmission,
  mapMisconceptionsToErrorCodes,
  wrapHomeworkEvidenceEnvelope,
  type CorrectorEvidenceBlock,
  type HomeworkMarkingWithEvidence,
} from './homework-evidence.mapper';
import {
  OntologyEvidencePipelineService,
  type PipelineQuestionInput,
} from '../cognitive/ontology-evidence-pipeline.service';
import { ConsolidationJobAService } from './consolidation/consolidation-job-a.service';
import { ConsolidationJobBService } from './consolidation/consolidation-job-b.service';
import { WorkingMemoryJobAService } from './working-memory/working-memory-job-a.service';

type GradedQuestionItem = {
  questionNumber: string;
  question: string;
  marking: HomeworkMarkingWithEvidence;
  /** Snapshotted worksheet model solution — must survive marking overwrite. */
  modelSolution?: unknown;
  extracted: {
    studentAnswer?: string | null;
    studentWork?: string | null;
    extractionConfidence?: number | null;
    hasStudentWork?: boolean;
  };
};

@Injectable()
export class HomeworkCaptureService {
  private readonly logger = new Logger(HomeworkCaptureService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly orchestrator: LearningCaptureOrchestrator,
    private readonly conceptResolver: ConceptResolverService,
    private readonly events: EventEmitter2,
    private readonly ontologyPipeline: OntologyEvidencePipelineService,
    private readonly consolidationJobA: ConsolidationJobAService,
    private readonly consolidationJobB: ConsolidationJobBService,
    private readonly workingMemoryJobA: WorkingMemoryJobAService,
  ) {}

  async afterHomeworkGraded(input: {
    submissionId: string;
    studentId: string;
    assignmentTitle: string;
    classLevel?: number | null;
    chapterLabel?: string | null;
    gradeLevel?: GradeLevel | null;
    items: GradedQuestionItem[];
    questionByNumber: Map<
      string,
      { id: string; prompt: string; answer: string | null; marks: number | null; metadata?: unknown }
    >;
    answerCopies?: Array<{ id: string; metadata?: unknown }>;
  }) {
    try {
      // Cascade deletes StudentEvidenceObservation via Attempt relation.
      await this.prisma.attempt.deleteMany({
        where: { assignmentSubmissionId: input.submissionId },
      });

      const user = await this.prisma.user.findUnique({
        where: { id: input.studentId },
        select: { tenantId: true },
      });

      const submission = await this.prisma.assignmentSubmission.findUnique({
        where: { id: input.submissionId },
        select: {
          id: true,
          submittedAt: true,
          firstSubmittedAt: true,
          resubmitCount: true,
          status: true,
          reopenedAfterReturn: true,
          assignment: { select: { dueAt: true } },
        },
      });

      await this.orchestrator.captureStudentLearningEvent({
        userId: input.studentId,
        source: 'homework',
        eventType: 'homework.graded',
        entityType: 'assignment_submission',
        entityId: input.submissionId,
        tenantId: user?.tenantId ?? null,
        idempotencyKey: `homework-graded:${input.submissionId}`,
        rawPayload: versionedPayload('learningEventPayload', {
          assignmentTitle: input.assignmentTitle,
          questionCount: input.items.length,
          evidenceSchemaVersion: EVIDENCE_SCHEMA_VERSION,
        }),
      });

      const ontologyQuestions: PipelineQuestionInput[] = [];

      for (const item of input.items) {
        const worksheetQuestion = input.questionByNumber.get(item.questionNumber);
        if (!worksheetQuestion) continue;

        const maxMarks = item.marking.totalMarks || worksheetQuestion.marks || 1;
        const awardedMarks = item.marking.awardedMarks ?? 0;
        const performanceRatio =
          maxMarks > 0 ? Math.max(0, Math.min(1, awardedMarks / maxMarks)) : 0;
        const isCorrect = performanceRatio >= 0.85;
        const extractionConfidence = item.extracted.extractionConfidence ?? null;
        const hasStudentWork =
          item.extracted.hasStudentWork ??
          !!(item.extracted.studentWork?.trim() || item.extracted.studentAnswer?.trim());

        const errorCodes = mapMisconceptionsToErrorCodes(
          item.marking.evidence?.misconceptions,
          item.marking.conceptualWeaknesses,
        );

        const conceptIds = await this.resolveConceptIds(input, worksheetQuestion, item);
        const conceptLabel = conceptIds.length
          ? (
              await this.prisma.concept.findUnique({
                where: { id: conceptIds[0] },
                select: { name: true, code: true },
              })
            )?.name ?? null
          : null;

        const prior = await this.loadPriorHomeworkSignals({
          userId: input.studentId,
          conceptId: conceptIds[0] ?? null,
          excludeSubmissionId: input.submissionId,
        });

        // Chapter-scoped prior errors (fixes error_repeated never flipping true across chapter).
        const chapterPriorCodes = input.chapterLabel?.trim()
          ? await this.consolidationJobA.loadChapterPriorErrorCodes({
              userId: input.studentId,
              chapterLabel: input.chapterLabel.trim(),
              excludeSubmissionId: input.submissionId,
            })
          : [];
        const priorErrorCodes = [
          ...new Set([
            ...prior.errorCodes.map((c) => String(c).toUpperCase()),
            ...chapterPriorCodes,
          ]),
        ];

        const behavioral = deriveBehavioralFromSubmission({
          dueAt: submission?.assignment.dueAt ?? null,
          submittedAt: submission?.submittedAt ?? null,
          resubmitCount: submission?.resubmitCount ?? 0,
          status: submission?.status ?? null,
          reopenedAfterReturn: submission?.reopenedAfterReturn ?? false,
          priorPerformanceRatio: prior.performanceRatio,
          currentPerformanceRatio: performanceRatio,
          priorErrorCodes,
          currentErrorCodes: errorCodes,
        });

        const problemId = await this.materializeHomeworkProblem({
          userId: input.studentId,
          classLevel: input.classLevel ?? null,
          worksheetQuestionId: worksheetQuestion.id,
          prompt: worksheetQuestion.prompt,
          answer: worksheetQuestion.answer,
          marks: worksheetQuestion.marks,
          conceptIds,
        });

        const observationRows = buildHomeworkEvidenceObservations({
          marking: item.marking,
          extractionConfidence,
          performanceRatio,
          hasStudentWork,
          chapterLabel: input.chapterLabel,
          conceptLabel,
          behavioral,
        });

        const observationPayload = wrapHomeworkEvidenceEnvelope({
          questionNumber: item.questionNumber,
          awardedMarks,
          maxMarks,
          finalAnswerCorrect: item.marking.finalAnswerCorrect ?? null,
          markingRationale: item.marking.markingRationale ?? null,
          overallFeedback: item.marking.overallFeedback ?? null,
          strengths: item.marking.strengths ?? [],
          conceptualWeaknesses: item.marking.conceptualWeaknesses ?? [],
          improvementFocus: item.marking.improvementFocus ?? null,
          evidence: (item.marking.evidence ?? null) as CorrectorEvidenceBlock | null,
          behavioral,
          observations: observationRows,
          extractionConfidence,
          performanceRatio,
        });

        const existingGrade = await this.prisma.assignmentQuestionGrade.findFirst({
          where: {
            submissionId: input.submissionId,
            questionNumber: item.questionNumber,
          },
          select: { marking: true },
        });
        const existingMarking =
          existingGrade?.marking &&
          typeof existingGrade.marking === 'object' &&
          !Array.isArray(existingGrade.marking)
            ? (existingGrade.marking as Record<string, unknown>)
            : {};
        const modelSolution =
          item.modelSolution ??
          existingMarking.modelSolution ??
          null;
        const markingForStore = {
          ...existingMarking,
          ...observationPayload,
          modelSolution,
        };

        const attempt = await this.prisma.attempt.create({
          data: {
            userId: input.studentId,
            problemId,
            tenantId: user?.tenantId ?? null,
            context: SessionContext.HOMEWORK,
            answer: item.extracted.studentWork ?? item.extracted.studentAnswer ?? '',
            isCorrect,
            durationSec: 0,
            performanceRatio,
            extractionConfidence,
            observationSchemaVersion: ATTEMPT_OBSERVATION_SCHEMA,
            observationPayload: observationPayload as Prisma.InputJsonValue,
            errorCodes,
            assignmentSubmissionId: input.submissionId,
            worksheetQuestionId: worksheetQuestion.id,
          },
        });

        await this.prisma.assignmentQuestionGrade.updateMany({
          where: {
            submissionId: input.submissionId,
            questionNumber: item.questionNumber,
          },
          data: {
            attemptId: attempt.id,
            markingSchemaVersion: observationPayload.schemaVersion,
            // Merge observation envelope into existing marking so modelSolution
            // (and other grade-time fields) are not wiped.
            marking: markingForStore as unknown as Prisma.InputJsonValue,
          },
        });

        await this.prisma.studentEvidenceObservation.deleteMany({
          where: { attemptId: attempt.id },
        });
        let seoIds: string[] = [];
        let seoSummary = '';
        if (observationRows.length) {
          await this.prisma.studentEvidenceObservation.createMany({
            data: observationRows.map((row) => ({
              userId: input.studentId,
              attemptId: attempt.id,
              submissionId: input.submissionId,
              worksheetQuestionId: worksheetQuestion.id,
              family: row.family,
              dimension: row.dimension,
              value: row.value,
              score: row.score ?? null,
              confidence: row.confidence ?? 0.5,
              evidenceRefs: row.evidenceRefs
                ? (row.evidenceRefs as Prisma.InputJsonValue)
                : undefined,
              rawNote: row.rawNote ?? null,
              schemaVersion: MEMORY_SCHEMA_VERSIONS.studentEvidenceObservation,
              modelVersion: observationPayload.modelVersion as string,
              promptVersion: EVIDENCE_PROMPT_VERSION,
            })),
          });
          const seoRows = await this.prisma.studentEvidenceObservation.findMany({
            where: { attemptId: attempt.id },
            select: {
              id: true,
              family: true,
              dimension: true,
              value: true,
              confidence: true,
            },
          });
          // Quality gate: drop very low-confidence / unknown dims from ontology tagging input
          const usable = seoRows.filter(
            (r) =>
              r.confidence >= 0.35 &&
              r.value.toLowerCase() !== 'unknown' &&
              r.dimension !== 'skill',
          );
          seoIds = usable.map((r) => r.id);
          seoSummary = usable
            .slice(0, 24)
            .map((r) => `${r.family}.${r.dimension}=${r.value}`)
            .join('; ');
        }

        ontologyQuestions.push({
          questionNumber: item.questionNumber,
          worksheetQuestionId: worksheetQuestion.id,
          prompt: worksheetQuestion.prompt,
          attemptId: attempt.id,
          performanceRatio,
          errorCodes: errorCodes.map(String),
          studentWork: item.extracted.studentWork ?? item.extracted.studentAnswer ?? null,
          markingSummary: [
            item.marking.markingRationale,
            item.marking.overallFeedback,
            item.marking.improvementFocus,
            ...(item.marking.conceptualWeaknesses ?? []).map(
              (w) => `${w.area ?? ''}: ${w.description ?? ''}`,
            ),
          ]
            .filter(Boolean)
            .join(' | ')
            .slice(0, 1500),
          seoIds,
          seoSummary,
        });

        if (!isCorrect && errorCodes.length) {
          await this.prisma.wrongNote.upsert({
            where: { userId_problemId: { userId: input.studentId, problemId } },
            update: {
              occurrences: { increment: 1 },
              errorType: errorTypeFromErrorCodes(errorCodes, ErrorType.OTHER),
              errorCodes,
              insight: item.marking.improvementFocus ?? item.marking.markingRationale ?? '',
            },
            create: {
              userId: input.studentId,
              problemId,
              errorType: errorTypeFromErrorCodes(errorCodes, ErrorType.OTHER),
              errorCodes,
              insight: item.marking.improvementFocus ?? item.marking.markingRationale ?? '',
              status: 'PENDING',
            },
          });
        }

        const signal = homeworkEvidenceSignal(performanceRatio);
        const summary =
          item.marking.markingRationale?.trim() ||
          `Homework Q${item.questionNumber}: ${Math.round(performanceRatio * 100)}% (${awardedMarks}/${maxMarks}).`;

        const embeddings = this.buildEmbeddings(item, observationRows);

        const { event } = await this.orchestrator.captureStudentLearningEvent({
          userId: input.studentId,
          source: 'homework',
          eventType: 'homework.question_graded',
          entityType: 'attempt',
          entityId: attempt.id,
          tenantId: user?.tenantId ?? null,
          conceptId: conceptIds[0] ?? null,
          idempotencyKey: `homework-q:${input.submissionId}:${worksheetQuestion.id}`,
          rawPayload: versionedPayload('learningEventPayload', {
            submissionId: input.submissionId,
            worksheetQuestionId: worksheetQuestion.id,
            questionNumber: item.questionNumber,
            performanceRatio,
            extractionConfidence,
            awardedMarks,
            maxMarks,
            evidenceSchemaVersion: EVIDENCE_SCHEMA_VERSION,
            observationCount: observationRows.length,
          }),
          structured: {
            evidence: conceptIds.map((conceptId) => ({
              userId: input.studentId,
              conceptId,
              evidenceType: HOMEWORK_EVIDENCE_TYPES.homeworkGraded,
              signal: signal as 'supports_mastery' | 'supports_weakness' | 'neutral',
              summary,
              sourceEntityType: 'attempt',
              sourceEntityId: attempt.id,
              metadata: observationPayload as Record<string, unknown>,
            })),
            embedding: embeddings[0]
              ? {
                  content: embeddings[0].content,
                  chunkType: embeddings[0].chunkType,
                  conceptId: conceptIds[0] ?? null,
                }
              : undefined,
          },
        });

        // Dimension rollups for strongest weakness / strength dimensions.
        const rollups = this.selectDimensionRollups(observationRows);
        for (const rollup of rollups) {
          for (const conceptId of conceptIds.slice(0, 1)) {
            await this.orchestrator.captureStudentLearningEvent({
              userId: input.studentId,
              source: 'homework',
              eventType: 'homework.evidence_extracted',
              entityType: 'attempt',
              entityId: attempt.id,
              conceptId,
              tenantId: user?.tenantId ?? null,
              idempotencyKey: `homework-ev:${attempt.id}:${rollup.dimension}`,
              rawPayload: versionedPayload('learningEventPayload', {
                family: rollup.family,
                dimension: rollup.dimension,
                value: rollup.value,
                confidence: rollup.confidence,
                promptVersion: EVIDENCE_PROMPT_VERSION,
              }),
              structured: {
                evidence: {
                  userId: input.studentId,
                  conceptId,
                  evidenceType: HOMEWORK_EVIDENCE_TYPES.homeworkDimensionRollup,
                  signal:
                    rollup.value === 'incorrect' || rollup.value === 'low'
                      ? 'supports_weakness'
                      : rollup.value === 'correct' || rollup.value === 'high'
                        ? 'supports_mastery'
                        : 'neutral',
                  summary: `${rollup.dimension}=${rollup.value}`,
                  sourceEntityType: 'attempt',
                  sourceEntityId: attempt.id,
                  weight: 0.5,
                  metadata: {
                    family: rollup.family,
                    dimension: rollup.dimension,
                    value: rollup.value,
                    confidence: rollup.confidence,
                    rawNote: rollup.rawNote,
                  },
                },
              },
            });
          }
        }

        for (const extra of embeddings.slice(1)) {
          await this.orchestrator.captureStudentLearningEvent({
            userId: input.studentId,
            source: 'homework',
            eventType: 'homework.embedding',
            entityType: 'attempt',
            entityId: attempt.id,
            conceptId: conceptIds[0] ?? null,
            rawPayload: versionedPayload('learningEventPayload', { chunkType: extra.chunkType }),
            structured: {
              embedding: {
                content: extra.content,
                chunkType: extra.chunkType,
                conceptId: conceptIds[0] ?? null,
              },
            },
            idempotencyKey: `homework-embed:${attempt.id}:${extra.chunkType}:${extra.content.slice(0, 32)}`,
          });
        }

        void event;

        this.events.emit('attempt.completed', {
          id: attempt.id,
          userId: input.studentId,
          problemId,
          isCorrect,
          durationSec: 0,
          isRetry: false,
          tenantId: user?.tenantId ?? null,
          errorCodes,
          performanceRatio,
          context: SessionContext.HOMEWORK,
        });
      }

      await this.linkAnswerCopiesToQuestions(input.submissionId, input.items, input.answerCopies ?? []);

      const gradeNum =
        typeof input.classLevel === 'number'
          ? input.classLevel
          : input.gradeLevel
            ? Number(String(input.gradeLevel).replace(/\D/g, '')) || null
            : null;

      let questionChapters: Array<{
        attemptId: string;
        questionNumber: string;
        chapterCode: string | null;
        chapterTitle: string | null;
        resolveStatus: string;
      }> = [];

      if (ontologyQuestions.length) {
        try {
          const result = await this.ontologyPipeline.processHomeworkSubmission({
            userId: input.studentId,
            submissionId: input.submissionId,
            chapterLabel: input.chapterLabel,
            grade: gradeNum,
            ncertClass: gradeNum != null ? `CLASS_${gradeNum}` : null,
            questions: ontologyQuestions,
          });
          questionChapters = result.questionChapters;
          this.logger.log(
            `Ontology profile update for ${input.submissionId}: processed=${result.processed} applied=${result.applied} reviews=${result.reviews} chapters=${result.questionChapters.filter((c) => c.chapterCode).length}`,
          );

          await this.backfillQuestionChapterMetadata(result.questionChapters);
        } catch (ontErr) {
          this.logger.error(
            `Ontology pipeline failed for ${input.submissionId}: ${(ontErr as Error).message}`,
          );
        }
      }

      // Frequency Job A (internal signals) per chapter, Job B if due, then Working Memory update.
      // Tier 2 prose notes are no longer treated as memory (generation removed).
      if (ontologyQuestions.length && questionChapters.length) {
        try {
          const byChapter = new Map<
            string,
            {
              chapterTitle: string | null;
              attempts: Array<{
                attemptId: string;
                errorCodes: string[];
                questionNumber: string;
              }>;
            }
          >();
          const qByAttempt = new Map(ontologyQuestions.map((q) => [q.attemptId, q]));
          for (const ch of questionChapters) {
            if (!ch.chapterCode || ch.resolveStatus !== 'ok') continue;
            const q = qByAttempt.get(ch.attemptId);
            if (!q) continue;
            const bucket = byChapter.get(ch.chapterCode) ?? {
              chapterTitle: ch.chapterTitle,
              attempts: [],
            };
            bucket.attempts.push({
              attemptId: q.attemptId,
              errorCodes: q.errorCodes,
              questionNumber: q.questionNumber,
            });
            byChapter.set(ch.chapterCode, bucket);
          }

          for (const [chapterCode, bucket] of byChapter) {
            const jobA = await this.consolidationJobA.processSubmission({
              userId: input.studentId,
              submissionId: input.submissionId,
              chapterCode,
              chapterLabel: bucket.chapterTitle,
              grade: gradeNum,
              attempts: bucket.attempts,
            });
            this.logger.log(
              `Consolidation Job A for ${input.submissionId}: chapter=${chapterCode} patterns=${jobA.patternsUpserted} cursor=${jobA.episodesSinceLastScan} jobB=${jobA.shouldRunJobB}`,
            );
            if (jobA.shouldRunJobB) {
              const jobB = await this.consolidationJobB.scanStudentChapter({
                userId: input.studentId,
                chapterCode,
                chapterLabel: bucket.chapterTitle,
              });
              this.logger.log(
                `Consolidation Job B for ${input.submissionId}: chapter=${chapterCode} upserts=${jobB.patternsUpserted} changed=${jobB.patternsChanged}`,
              );
            }
          }

          const wm = await this.workingMemoryJobA.processSubmission({
            userId: input.studentId,
            submissionId: input.submissionId,
            chapters: [...byChapter.entries()].map(([chapterCode, bucket]) => ({
              chapterCode,
              chapterTitle: bucket.chapterTitle,
              attemptIds: bucket.attempts.map((a) => a.attemptId),
            })),
          });
          this.logger.log(
            `Working Memory for ${input.submissionId}: updated=${wm.updated} items=${wm.itemCount}`,
          );
        } catch (consErr) {
          this.logger.error(
            `Consolidation / Working Memory failed for ${input.submissionId}: ${(consErr as Error).message}`,
          );
        }
      }
    } catch (err) {
      this.logger.error(`Homework capture failed for ${input.submissionId}: ${(err as Error).message}`);
    }
  }

  /**
   * Pipeline resolves chapter per question after SEO rows exist — rewrite
   * metadata.chapter / metadata.chapter_code so Job A/B chapter lookups work.
   */
  private async backfillQuestionChapterMetadata(
    questionChapters: Array<{
      attemptId: string;
      chapterCode: string | null;
      chapterTitle: string | null;
    }>,
  ) {
    for (const ch of questionChapters) {
      if (!ch.chapterCode) continue;
      const title = ch.chapterTitle?.trim() || ch.chapterCode;
      await this.prisma.studentEvidenceObservation.updateMany({
        where: {
          attemptId: ch.attemptId,
          family: 'metadata',
          dimension: 'chapter',
        },
        data: {
          value: title,
          confidence: 0.9,
        },
      });

      const existingCode = await this.prisma.studentEvidenceObservation.findFirst({
        where: {
          attemptId: ch.attemptId,
          family: 'metadata',
          dimension: 'chapter_code',
        },
        select: { id: true, userId: true, submissionId: true, worksheetQuestionId: true },
      });
      if (existingCode) {
        await this.prisma.studentEvidenceObservation.update({
          where: { id: existingCode.id },
          data: { value: ch.chapterCode, confidence: 0.95 },
        });
      } else {
        const seed = await this.prisma.studentEvidenceObservation.findFirst({
          where: { attemptId: ch.attemptId },
          select: {
            userId: true,
            submissionId: true,
            worksheetQuestionId: true,
            modelVersion: true,
          },
        });
        if (!seed) continue;
        await this.prisma.studentEvidenceObservation.create({
          data: {
            userId: seed.userId,
            attemptId: ch.attemptId,
            submissionId: seed.submissionId,
            worksheetQuestionId: seed.worksheetQuestionId,
            family: 'metadata',
            dimension: 'chapter_code',
            value: ch.chapterCode,
            confidence: 0.95,
            schemaVersion: MEMORY_SCHEMA_VERSIONS.studentEvidenceObservation,
            modelVersion: seed.modelVersion,
            promptVersion: EVIDENCE_PROMPT_VERSION,
          },
        });
      }
    }
  }

  private buildEmbeddings(
    item: GradedQuestionItem,
    observationRows: Array<{ family: string; dimension: string; value: string; rawNote?: string | null }>,
  ) {
    const embeddings: Array<{ content: string; chunkType: string }> = [];
    for (const weakness of item.marking.conceptualWeaknesses ?? []) {
      const text = [weakness.area, weakness.description, weakness.severity].filter(Boolean).join(' — ');
      if (text.length > 12) embeddings.push({ content: text, chunkType: 'homework_diagnosis' });
    }
    if (item.marking.improvementFocus && item.marking.improvementFocus.length > 12) {
      embeddings.push({ content: item.marking.improvementFocus, chunkType: 'homework_diagnosis' });
    }
    for (const strength of item.marking.strengths ?? []) {
      if (strength.length > 12) embeddings.push({ content: strength, chunkType: 'homework_strength' });
    }
    for (const row of observationRows.filter((r) => r.family === 'reasoning' && r.rawNote).slice(0, 2)) {
      const text = `${row.dimension}: ${row.value} — ${row.rawNote}`;
      if (text.length > 12) embeddings.push({ content: text, chunkType: 'homework_diagnosis' });
    }
    return embeddings;
  }

  private selectDimensionRollups(
    rows: Array<{
      family: string;
      dimension: string;
      value: string;
      confidence?: number | null;
      rawNote?: string | null;
    }>,
  ) {
    const reasoning = rows.filter((r) => r.family === 'reasoning' && r.value !== 'unknown');
    const weak = reasoning
      .filter((r) => r.value === 'incorrect' || r.value === 'low' || r.value === 'partial')
      .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))
      .slice(0, 2);
    const strong = reasoning
      .filter((r) => r.value === 'correct' || r.value === 'high')
      .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))
      .slice(0, 1);
    return [...weak, ...strong];
  }

  private async loadPriorHomeworkSignals(input: {
    userId: string;
    conceptId: string | null;
    excludeSubmissionId: string;
  }) {
    if (!input.conceptId) {
      return { performanceRatio: null as number | null, errorCodes: [] as string[] };
    }
    const prior = await this.prisma.attempt.findFirst({
      where: {
        userId: input.userId,
        context: SessionContext.HOMEWORK,
        assignmentSubmissionId: { not: input.excludeSubmissionId },
        OR: [
          { problem: { concepts: { some: { conceptId: input.conceptId } } } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      select: { performanceRatio: true, errorCodes: true },
    });
    return {
      performanceRatio: prior?.performanceRatio ?? null,
      errorCodes: (prior?.errorCodes ?? []).map(String),
    };
  }

  private async resolveConceptIds(
    input: {
      studentId: string;
      classLevel?: number | null;
      chapterLabel?: string | null;
    },
    worksheetQuestion: { id: string; prompt: string; answer: string | null; metadata?: unknown },
    item: GradedQuestionItem,
  ): Promise<string[]> {
    const meta = (worksheetQuestion.metadata ?? {}) as {
      conceptIds?: string[];
      conceptCodes?: string[];
    };
    if (meta.conceptIds?.length) return meta.conceptIds;

    const resolution = await this.conceptResolver.resolve({
      userId: input.studentId,
      classLevel: input.classLevel ?? null,
      chapter: input.chapterLabel ?? null,
      question: worksheetQuestion.prompt,
      answer: worksheetQuestion.answer,
      stepwiseMarking: item.marking,
    });
    return resolution.concepts.map((c) => c.id);
  }

  private async materializeHomeworkProblem(input: {
    userId: string;
    classLevel: number | null;
    worksheetQuestionId: string;
    prompt: string;
    answer: string | null;
    marks: number | null;
    conceptIds: string[];
  }): Promise<string> {
    const source = `homework:worksheetQuestion:${input.worksheetQuestionId}`;
    const existing = await this.prisma.problem.findFirst({
      where: { source },
      select: { id: true },
    });
    if (existing) return existing.id;

    const level = input.marks && input.marks >= 4 ? 4 : 3;
    let unitId: string | null = null;
    if (input.conceptIds.length) {
      const concept = await this.prisma.concept.findUnique({
        where: { id: input.conceptIds[0] },
        select: { unitId: true },
      });
      unitId = concept?.unitId ?? null;
    }
    if (!unitId) {
      const fallback = await this.prisma.unit.upsert({
        where: { name: 'Homework Questions' },
        update: {},
        create: {
          name: 'Homework Questions',
          order: 997,
          gradeLevels: input.classLevel ? [`CLASS_${input.classLevel}` as GradeLevel] : [],
        },
        select: { id: true },
      });
      unitId = fallback.id;
    }

    const problem = await this.prisma.problem.create({
      data: {
        source,
        unitId,
        difficulty: difficultyFromLevel(level),
        body: input.prompt,
        answer: input.answer ?? '',
        difficultyLevel: level,
        expectedTimeSec: 120,
        concepts: input.conceptIds.length
          ? { create: input.conceptIds.map((conceptId) => ({ conceptId, weight: 1 })) }
          : undefined,
      },
      select: { id: true },
    });
    return problem.id;
  }

  private async linkAnswerCopiesToQuestions(
    submissionId: string,
    items: GradedQuestionItem[],
    answerCopies: Array<{ id: string; metadata?: unknown }>,
  ) {
    if (!answerCopies.length) return;
    const questionNumbers = items.map((i) => i.questionNumber);
    for (const copy of answerCopies) {
      const existing = (copy.metadata ?? {}) as Record<string, unknown>;
      await this.prisma.studentAnswerCopy.update({
        where: { id: copy.id },
        data: {
          metadata: wrapAnswerCopyMetadata({
            ...existing,
            submissionId,
            linkedQuestionNumbers: questionNumbers,
          }) as Prisma.InputJsonValue,
        },
      });
    }
  }
}
