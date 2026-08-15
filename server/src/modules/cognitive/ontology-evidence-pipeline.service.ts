import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import { OntologyBucketUpdaterService } from './ontology-bucket-updater.service';
import { OntologyCatalogService, type OntologyPool } from './ontology-catalog.service';
import { OntologyChapterResolverService } from './ontology-chapter-resolver.service';
import { OntologyTaggerService } from './ontology-tagger.service';

export type PipelineQuestionInput = {
  questionNumber: string;
  worksheetQuestionId: string;
  prompt: string;
  attemptId: string;
  performanceRatio: number;
  errorCodes: string[];
  studentWork?: string | null;
  markingSummary: string;
  seoIds: string[];
  seoSummary: string;
};

export type PipelineQuestionChapter = {
  attemptId: string;
  questionNumber: string;
  worksheetQuestionId: string;
  chapterCode: string | null;
  chapterTitle: string | null;
  resolveStatus: 'ok' | 'unresolved' | 'empty_chapter';
  reasonCode: string;
};

@Injectable()
export class OntologyEvidencePipelineService {
  private readonly logger = new Logger(OntologyEvidencePipelineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: OntologyCatalogService,
    private readonly chapterResolver: OntologyChapterResolverService,
    private readonly tagger: OntologyTaggerService,
    private readonly updater: OntologyBucketUpdaterService,
  ) {}

  async processHomeworkSubmission(input: {
    userId: string;
    submissionId: string;
    /** Optional paper label only — not used as mastery pool key. */
    chapterLabel?: string | null;
    grade?: number | null;
    ncertClass?: string | null;
    questions: PipelineQuestionInput[];
  }): Promise<{
    processed: number;
    applied: number;
    reviews: number;
    questionChapters: PipelineQuestionChapter[];
  }> {
    let applied = 0;
    let reviews = 0;
    const questionChapters: PipelineQuestionChapter[] = [];

    // Idempotent regrade/replay: drop prior ontology rows for this submission
    // (attempts/SEO are already recreated upstream). Bucket mastery states are
    // cumulative and intentionally kept. GRAPH_GAP reviews are catalog work —
    // exclude them from the wipe (OntologyGraphGap rows are also kept).
    await this.prisma.$transaction([
      this.prisma.studentOntologyEvidenceLink.deleteMany({
        where: { submissionId: input.submissionId },
      }),
      this.prisma.studentBucketDelta.deleteMany({
        where: { submissionId: input.submissionId },
      }),
      this.prisma.ontologyTagReview.deleteMany({
        where: {
          submissionId: input.submissionId,
          NOT: {
            proposedJson: {
              path: ['kind'],
              equals: 'GRAPH_GAP',
            },
          },
        },
      }),
    ]);

    const classChapters = await this.catalog.listChaptersForGrade(input.grade ?? null);
    const poolCache = new Map<string, OntologyPool>();

    for (const q of input.questions) {
      try {
        const resolved = await this.chapterResolver.resolve({
          questionPrompt: q.prompt,
          markingSummary: q.markingSummary,
          studentWork: q.studentWork,
          chapters: classChapters,
        });

        if (!resolved.chapterCode) {
          await this.updater.enqueueChapterUnresolved({
            userId: input.userId,
            submissionId: input.submissionId,
            chapterLabel: input.chapterLabel,
            grade: input.grade,
            ncertClass: input.ncertClass,
            resolveStatus: 'unresolved',
            chapterCode: null,
            questionCount: 1,
            questionNumber: q.questionNumber,
            attemptId: q.attemptId,
            worksheetQuestionId: q.worksheetQuestionId,
            reasonCodeOverride: resolved.reasonCode,
          });
          reviews++;
          questionChapters.push({
            attemptId: q.attemptId,
            questionNumber: q.questionNumber,
            worksheetQuestionId: q.worksheetQuestionId,
            chapterCode: null,
            chapterTitle: null,
            resolveStatus: 'unresolved',
            reasonCode: resolved.reasonCode,
          });
          continue;
        }

        let pool = poolCache.get(resolved.chapterCode);
        if (!pool) {
          pool = await this.catalog.loadPoolByChapterCode(resolved.chapterCode);
          poolCache.set(resolved.chapterCode, pool);
        }

        if (pool.poolScope !== 'chapter' || pool.resolveStatus !== 'ok') {
          const resolveStatus =
            pool.resolveStatus === 'empty_chapter' ? 'empty_chapter' : 'unresolved';
          await this.updater.enqueueChapterUnresolved({
            userId: input.userId,
            submissionId: input.submissionId,
            chapterLabel: resolved.chapterTitle ?? input.chapterLabel,
            grade: input.grade,
            ncertClass: input.ncertClass,
            resolveStatus,
            chapterCode: resolved.chapterCode,
            questionCount: 1,
            questionNumber: q.questionNumber,
            attemptId: q.attemptId,
            worksheetQuestionId: q.worksheetQuestionId,
          });
          reviews++;
          questionChapters.push({
            attemptId: q.attemptId,
            questionNumber: q.questionNumber,
            worksheetQuestionId: q.worksheetQuestionId,
            chapterCode: resolved.chapterCode,
            chapterTitle: resolved.chapterTitle,
            resolveStatus,
            reasonCode:
              resolveStatus === 'empty_chapter'
                ? 'UNKNOWN_CHAPTER_EMPTY_POOL'
                : resolved.reasonCode,
          });
          continue;
        }

        questionChapters.push({
          attemptId: q.attemptId,
          questionNumber: q.questionNumber,
          worksheetQuestionId: q.worksheetQuestionId,
          chapterCode: resolved.chapterCode,
          chapterTitle: resolved.chapterTitle,
          resolveStatus: 'ok',
          reasonCode: resolved.reasonCode,
        });

        const conceptLabels = new Map(pool.concepts.map((c) => [c.conceptId, c.conceptName]));
        const skillLabels = new Map(pool.skills.map((s) => [s.skillId, s.skillName]));
        const miscLabels = new Map(pool.misconceptions.map((m) => [m.misconceptionId, m.label]));
        const strengthLabels = new Map(pool.strengths.map((s) => [s.strengthId, s.label]));
        const graphSkills = pool.skills.map((s) => ({
          skillId: s.skillId,
          conceptId: s.conceptId,
        }));
        const graphSkillMisc = pool.skillMisc.map((x) => ({
          skillId: x.skillId,
          misconceptionId: x.misconceptionId,
        }));
        const graphSkillStrength = pool.skillStrength.map((x) => ({
          skillId: x.skillId,
          strengthId: x.strengthId,
        }));

        const tag = await this.tagger.tag({
          questionPrompt: q.prompt,
          studentWork: q.studentWork,
          markingSummary: q.markingSummary,
          performanceRatio: q.performanceRatio,
          errorCodes: q.errorCodes,
          seoSummary: q.seoSummary,
          pool,
        });

        const hasConceptOrSkill = tag.concepts.length > 0 || tag.skills.length > 0;
        // Exact-misc miss with usable concept/skill tags: apply those, enqueue misc review.
        const miscReviewOnly =
          tag.miscUnknown === true && !tag.unknown && hasConceptOrSkill;

        const applyArgs = {
          userId: input.userId,
          attemptId: q.attemptId,
          submissionId: input.submissionId,
          worksheetQuestionId: q.worksheetQuestionId,
          questionNumber: q.questionNumber,
          questionPrompt: q.prompt,
          performanceRatio: q.performanceRatio,
          errorCodes: q.errorCodes,
          seoIds: q.seoIds,
          conceptLabels,
          skillLabels,
          miscLabels,
          strengthLabels,
          skills: graphSkills,
          skillMisc: graphSkillMisc,
          skillStrength: graphSkillStrength,
        };

        if (miscReviewOnly) {
          await this.updater.applyTagResult({
            ...applyArgs,
            tag: { ...tag, misconceptions: [], confidence: Math.max(tag.confidence, 0.55) },
          });
          applied++;
          await this.updater.enqueueUnknown({
            userId: input.userId,
            attemptId: q.attemptId,
            submissionId: input.submissionId,
            worksheetQuestionId: q.worksheetQuestionId,
            seoIds: q.seoIds,
            tag,
            questionNumber: q.questionNumber,
            errorCodes: q.errorCodes,
            seoSummary: q.seoSummary,
            miscReviewOnly: true,
          });
          reviews++;
          continue;
        }

        const needsReview =
          tag.unknown ||
          tag.miscUnknown === true ||
          tag.confidence < this.tagger.autoApplyThreshold;

        if (needsReview) {
          await this.updater.enqueueUnknown({
            userId: input.userId,
            attemptId: q.attemptId,
            submissionId: input.submissionId,
            worksheetQuestionId: q.worksheetQuestionId,
            seoIds: q.seoIds,
            tag,
            questionNumber: q.questionNumber,
            errorCodes: q.errorCodes,
            seoSummary: q.seoSummary,
          });
          reviews++;
          continue;
        }

        await this.updater.applyTagResult({
          ...applyArgs,
          tag,
        });
        applied++;
      } catch (err) {
        this.logger.error(
          `Ontology pipeline failed Q${q.questionNumber}: ${(err as Error).message}`,
        );
        questionChapters.push({
          attemptId: q.attemptId,
          questionNumber: q.questionNumber,
          worksheetQuestionId: q.worksheetQuestionId,
          chapterCode: null,
          chapterTitle: null,
          resolveStatus: 'unresolved',
          reasonCode: 'PIPELINE_ERROR',
        });
      }
    }

    return {
      processed: input.questions.length,
      applied,
      reviews,
      questionChapters,
    };
  }
}
