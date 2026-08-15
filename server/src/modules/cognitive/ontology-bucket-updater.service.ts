import { Injectable } from '@nestjs/common';
import {
  MisconceptionActivationStatus,
  OntologyBucketType,
  OntologyEvidencePolarity,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import {
  buildEvidencePolarityContext,
  polarityForTaggedConcept,
  polarityForTaggedSkill,
  polaritySign,
  type EvidenceGraphSkill,
  type EvidenceGraphSkillMisc,
  type EvidenceGraphSkillStrength,
} from './ontology-evidence-polarity';
import {
  evidenceTargetsForQuestionLevelVia,
  isQuestionLevelPolarityVia,
  OntologyGraphGapService,
  pickSuggestedSkillId,
} from './ontology-graph-gap.service';
import {
  applyMasteryDelta,
  clamp01,
  masteryStep,
  misconceptionActivationStep,
  strengthActivationStep,
} from './ontology-mastery.math';
import type { OntologyTagResult } from './ontology-tagger.service';

@Injectable()
export class OntologyBucketUpdaterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly graphGaps: OntologyGraphGapService,
  ) {}

  async applyTagResult(input: {
    userId: string;
    attemptId: string;
    submissionId: string;
    worksheetQuestionId: string;
    questionNumber: string;
    /** Optional prompt snippet for graph-gap triage. */
    questionPrompt?: string | null;
    /** Kept for callers/audit; not used for polarity. */
    performanceRatio?: number;
    errorCodes?: string[];
    seoIds: string[];
    tag: OntologyTagResult;
    conceptLabels: Map<string, string>;
    skillLabels: Map<string, string>;
    miscLabels: Map<string, string>;
    strengthLabels: Map<string, string>;
    skills?: EvidenceGraphSkill[];
    skillMisc?: EvidenceGraphSkillMisc[];
    skillStrength?: EvidenceGraphSkillStrength[];
  }): Promise<{ linkIds: string[]; deltaIds: string[]; applied: boolean }> {
    const linkIds: string[] = [];
    const deltaIds: string[] = [];

    const evidenceCtx = buildEvidencePolarityContext({
      taggedMisconceptionIds: input.tag.misconceptions.map((m) => m.misconceptionId),
      taggedStrengthIds: input.tag.strengths.map((s) => s.strengthId),
      errorCodes: input.errorCodes ?? [],
      skills: input.skills ?? [],
      skillMisc: input.skillMisc ?? [],
      skillStrength: input.skillStrength ?? [],
    });

    const weightSum =
      input.tag.concepts.reduce((a, c) => a + Math.max(0.01, c.weight), 0) || 1;

    for (const c of input.tag.concepts) {
      const decision = polarityForTaggedConcept(c.conceptId, evidenceCtx);
      const share = Math.max(0.01, c.weight) / weightSum;
      const deltaHint =
        masteryStep({
          polarity: polaritySign(decision.polarity),
          confidence: input.tag.confidence,
          difficulty: input.tag.difficulty,
          bloomLevel: input.tag.bloomLevel,
        }) * share;

      const link = await this.prisma.studentOntologyEvidenceLink.create({
        data: {
          userId: input.userId,
          attemptId: input.attemptId,
          submissionId: input.submissionId,
          worksheetQuestionId: input.worksheetQuestionId,
          seoIds: input.seoIds,
          conceptId: c.conceptId,
          polarity: decision.polarity,
          confidence: input.tag.confidence,
          deltaHint,
          reasonCode: input.tag.reasonCode,
          reasonText: input.tag.rationale,
          difficulty: input.tag.difficulty,
          bloomLevel: input.tag.bloomLevel,
          needsReview: false,
          applied: true,
        },
      });
      linkIds.push(link.id);

      const before = await this.prisma.studentConceptMastery.findUnique({
        where: {
          userId_conceptId: { userId: input.userId, conceptId: c.conceptId },
        },
      });
      const beforeVal = before?.mastery ?? 0.5;
      const afterVal = applyMasteryDelta(beforeVal, deltaHint);
      const label = input.conceptLabels.get(c.conceptId) ?? c.conceptId;
      const description = `Q${input.questionNumber}: ${decision.polarity} on ${label} (${decision.via}); mastery ${beforeVal.toFixed(2)} → ${afterVal.toFixed(2)} (${input.tag.difficulty}/${input.tag.bloomLevel}).`;

      await this.prisma.studentConceptMastery.upsert({
        where: {
          userId_conceptId: { userId: input.userId, conceptId: c.conceptId },
        },
        create: {
          userId: input.userId,
          conceptId: c.conceptId,
          mastery: afterVal,
          confidence: input.tag.confidence,
          evidenceCount: 1,
          supportCount: decision.polarity === OntologyEvidencePolarity.support ? 1 : 0,
          refuteCount: decision.polarity === OntologyEvidencePolarity.refute ? 1 : 0,
          lastReason: input.tag.reasonCode,
        },
        update: {
          mastery: afterVal,
          confidence: input.tag.confidence,
          evidenceCount: { increment: 1 },
          supportCount:
            decision.polarity === OntologyEvidencePolarity.support
              ? { increment: 1 }
              : undefined,
          refuteCount:
            decision.polarity === OntologyEvidencePolarity.refute
              ? { increment: 1 }
              : undefined,
          lastReason: input.tag.reasonCode,
        },
      });

      const delta = await this.prisma.studentBucketDelta.create({
        data: {
          userId: input.userId,
          bucketType: OntologyBucketType.CONCEPT,
          bucketId: c.conceptId,
          beforeValue: beforeVal,
          afterValue: afterVal,
          delta: afterVal - beforeVal,
          reasonCode: input.tag.reasonCode,
          reasonText: input.tag.rationale,
          description,
          evidenceLinkIds: [link.id],
          attemptId: input.attemptId,
          submissionId: input.submissionId,
          difficulty: input.tag.difficulty,
          bloomLevel: input.tag.bloomLevel,
        },
      });
      deltaIds.push(delta.id);

      if (isQuestionLevelPolarityVia(decision.via)) {
        const targets = evidenceTargetsForQuestionLevelVia({
          via: decision.via,
          taggedMisconceptionIds: input.tag.misconceptions.map((m) => m.misconceptionId),
          taggedStrengthIds: input.tag.strengths.map((s) => s.strengthId),
        });
        const suggestedSkillId = pickSuggestedSkillId({
          conceptId: c.conceptId,
          taggedSkillIds: input.tag.skills.map((s) => s.skillId),
          skills: input.skills ?? [],
        });
        for (const target of targets) {
          await this.graphGaps.recordQuestionLevelGap({
            userId: input.userId,
            conceptId: c.conceptId,
            evidenceKind: target.evidenceKind,
            evidenceId: target.evidenceId,
            suggestedSkillId,
            submissionId: input.submissionId,
            attemptId: input.attemptId,
            questionNumber: input.questionNumber,
            samplePrompt: input.questionPrompt,
            sampleRationale: input.tag.rationale,
          });
        }
      }
    }

    for (const sk of input.tag.skills) {
      const decision = polarityForTaggedSkill(sk.skillId, evidenceCtx);
      const deltaHint = masteryStep({
        polarity: polaritySign(decision.polarity),
        confidence: input.tag.confidence,
        difficulty: input.tag.difficulty,
        bloomLevel: input.tag.bloomLevel,
      });
      const link = await this.prisma.studentOntologyEvidenceLink.create({
        data: {
          userId: input.userId,
          attemptId: input.attemptId,
          submissionId: input.submissionId,
          worksheetQuestionId: input.worksheetQuestionId,
          seoIds: input.seoIds,
          skillId: sk.skillId,
          polarity: decision.polarity,
          confidence: input.tag.confidence,
          deltaHint,
          reasonCode: input.tag.reasonCode,
          reasonText: input.tag.rationale,
          difficulty: input.tag.difficulty,
          bloomLevel: input.tag.bloomLevel,
          needsReview: false,
          applied: true,
        },
      });
      linkIds.push(link.id);

      const before = await this.prisma.studentSkillMastery.findUnique({
        where: { userId_skillId: { userId: input.userId, skillId: sk.skillId } },
      });
      const beforeVal = before?.mastery ?? 0.5;
      const afterVal = applyMasteryDelta(beforeVal, deltaHint);
      const label = input.skillLabels.get(sk.skillId) ?? sk.skillId;

      await this.prisma.studentSkillMastery.upsert({
        where: { userId_skillId: { userId: input.userId, skillId: sk.skillId } },
        create: {
          userId: input.userId,
          skillId: sk.skillId,
          mastery: afterVal,
          confidence: input.tag.confidence,
          evidenceCount: 1,
          lastReason: input.tag.reasonCode,
        },
        update: {
          mastery: afterVal,
          confidence: input.tag.confidence,
          evidenceCount: { increment: 1 },
          lastReason: input.tag.reasonCode,
        },
      });

      const delta = await this.prisma.studentBucketDelta.create({
        data: {
          userId: input.userId,
          bucketType: OntologyBucketType.SKILL,
          bucketId: sk.skillId,
          beforeValue: beforeVal,
          afterValue: afterVal,
          delta: afterVal - beforeVal,
          reasonCode: input.tag.reasonCode,
          reasonText: input.tag.rationale,
          description: `Q${input.questionNumber}: skill ${label} ${decision.polarity} (${decision.via}); mastery ${beforeVal.toFixed(2)} → ${afterVal.toFixed(2)}.`,
          evidenceLinkIds: [link.id],
          attemptId: input.attemptId,
          submissionId: input.submissionId,
          difficulty: input.tag.difficulty,
          bloomLevel: input.tag.bloomLevel,
        },
      });
      deltaIds.push(delta.id);
    }

    for (const m of input.tag.misconceptions) {
      // Tagged misconception = error evidence → always raise activation.
      const activationDelta = Math.abs(
        misconceptionActivationStep({
          polarity: -1,
          confidence: input.tag.confidence,
        }),
      );

      const link = await this.prisma.studentOntologyEvidenceLink.create({
        data: {
          userId: input.userId,
          attemptId: input.attemptId,
          submissionId: input.submissionId,
          worksheetQuestionId: input.worksheetQuestionId,
          seoIds: input.seoIds,
          misconceptionId: m.misconceptionId,
          polarity: OntologyEvidencePolarity.refute,
          confidence: input.tag.confidence,
          deltaHint: activationDelta,
          reasonCode: input.tag.reasonCode,
          reasonText: input.tag.rationale,
          difficulty: input.tag.difficulty,
          bloomLevel: input.tag.bloomLevel,
          needsReview: false,
          applied: true,
        },
      });
      linkIds.push(link.id);

      const before = await this.prisma.studentMisconceptionState.findUnique({
        where: {
          userId_misconceptionId: {
            userId: input.userId,
            misconceptionId: m.misconceptionId,
          },
        },
      });
      const beforeVal = before?.activation ?? 0;
      const afterVal = clamp01(beforeVal + activationDelta);
      let status: MisconceptionActivationStatus = MisconceptionActivationStatus.ACTIVE;
      if (afterVal < 0.2) status = MisconceptionActivationStatus.RESOLVED;
      else if (activationDelta < 0) status = MisconceptionActivationStatus.IMPROVING;

      await this.prisma.studentMisconceptionState.upsert({
        where: {
          userId_misconceptionId: {
            userId: input.userId,
            misconceptionId: m.misconceptionId,
          },
        },
        create: {
          userId: input.userId,
          misconceptionId: m.misconceptionId,
          activation: afterVal,
          evidenceCount: 1,
          status,
          lastReason: input.tag.reasonCode,
        },
        update: {
          activation: afterVal,
          evidenceCount: { increment: 1 },
          status,
          lastReason: input.tag.reasonCode,
        },
      });

      const label = input.miscLabels.get(m.misconceptionId) ?? m.misconceptionId;
      const delta = await this.prisma.studentBucketDelta.create({
        data: {
          userId: input.userId,
          bucketType: OntologyBucketType.MISCONCEPTION,
          bucketId: m.misconceptionId,
          beforeValue: beforeVal,
          afterValue: afterVal,
          delta: afterVal - beforeVal,
          reasonCode: input.tag.reasonCode,
          reasonText: input.tag.rationale,
          description: `Q${input.questionNumber}: misconception ${label} activation ${beforeVal.toFixed(2)} → ${afterVal.toFixed(2)}.`,
          evidenceLinkIds: [link.id],
          attemptId: input.attemptId,
          submissionId: input.submissionId,
          difficulty: input.tag.difficulty,
          bloomLevel: input.tag.bloomLevel,
        },
      });
      deltaIds.push(delta.id);
    }

    // Strengths always apply when tagged — not gated on performanceRatio.
    for (const st of input.tag.strengths) {
      const step = strengthActivationStep(input.tag.confidence);
      const link = await this.prisma.studentOntologyEvidenceLink.create({
        data: {
          userId: input.userId,
          attemptId: input.attemptId,
          submissionId: input.submissionId,
          worksheetQuestionId: input.worksheetQuestionId,
          seoIds: input.seoIds,
          strengthId: st.strengthId,
          polarity: OntologyEvidencePolarity.support,
          confidence: input.tag.confidence,
          deltaHint: step,
          reasonCode: input.tag.reasonCode,
          reasonText: input.tag.rationale,
          difficulty: input.tag.difficulty,
          bloomLevel: input.tag.bloomLevel,
          needsReview: false,
          applied: true,
        },
      });
      linkIds.push(link.id);

      const before = await this.prisma.studentStrengthState.findUnique({
        where: {
          userId_strengthId: { userId: input.userId, strengthId: st.strengthId },
        },
      });
      const beforeVal = before?.activation ?? 0;
      const afterVal = clamp01(beforeVal + step);
      const label = input.strengthLabels.get(st.strengthId) ?? st.strengthId;

      await this.prisma.studentStrengthState.upsert({
        where: {
          userId_strengthId: { userId: input.userId, strengthId: st.strengthId },
        },
        create: {
          userId: input.userId,
          strengthId: st.strengthId,
          activation: afterVal,
          evidenceCount: 1,
          lastReason: input.tag.reasonCode,
        },
        update: {
          activation: afterVal,
          evidenceCount: { increment: 1 },
          lastReason: input.tag.reasonCode,
        },
      });

      const delta = await this.prisma.studentBucketDelta.create({
        data: {
          userId: input.userId,
          bucketType: OntologyBucketType.STRENGTH,
          bucketId: st.strengthId,
          beforeValue: beforeVal,
          afterValue: afterVal,
          delta: afterVal - beforeVal,
          reasonCode: input.tag.reasonCode,
          reasonText: input.tag.rationale,
          description: `Q${input.questionNumber}: strength ${label} activation ${beforeVal.toFixed(2)} → ${afterVal.toFixed(2)}.`,
          evidenceLinkIds: [link.id],
          attemptId: input.attemptId,
          submissionId: input.submissionId,
          difficulty: input.tag.difficulty,
          bloomLevel: input.tag.bloomLevel,
        },
      });
      deltaIds.push(delta.id);
    }

    return { linkIds, deltaIds, applied: true };
  }

  async enqueueUnknown(input: {
    userId: string;
    attemptId: string;
    submissionId: string;
    worksheetQuestionId: string;
    seoIds: string[];
    tag: OntologyTagResult;
    questionNumber: string;
    errorCodes?: string[];
    seoSummary?: string;
    /** When true, concepts/skills were already applied; review is for misc bucket only. */
    miscReviewOnly?: boolean;
  }): Promise<{ reviewId: string; linkId: string }> {
    const link = await this.prisma.studentOntologyEvidenceLink.create({
      data: {
        userId: input.userId,
        attemptId: input.attemptId,
        submissionId: input.submissionId,
        worksheetQuestionId: input.worksheetQuestionId,
        seoIds: input.seoIds,
        polarity: OntologyEvidencePolarity.refute,
        confidence: input.tag.confidence,
        deltaHint: 0,
        reasonCode: input.tag.reasonCode,
        reasonText: input.tag.rationale,
        difficulty: input.tag.difficulty,
        bloomLevel: input.tag.bloomLevel,
        needsReview: true,
        applied: false,
      },
    });

    const review = await this.prisma.ontologyTagReview.create({
      data: {
        userId: input.userId,
        attemptId: input.attemptId,
        submissionId: input.submissionId,
        // PENDING by default — human assigns appropriate misconception bucket.
        proposedJson: {
          questionNumber: input.questionNumber,
          tag: input.tag,
          linkId: link.id,
          seoIds: input.seoIds,
          errorCodes: input.errorCodes ?? [],
          seoSummary: (input.seoSummary ?? '').slice(0, 1200),
          rejectedMisconceptionIds: input.tag.rejectedMisconceptionIds ?? [],
          misconceptions: input.tag.misconceptions,
          miscUnknown: input.tag.miscUnknown === true,
          miscReviewOnly: input.miscReviewOnly === true,
          reviewTask:
            input.tag.miscUnknown === true
              ? 'Assign or create the correct misconception bucket for this UNKNOWN exact-match miss.'
              : 'Review proposed ontology tags and assign correct closed-set buckets.',
        } as Prisma.InputJsonValue,
      },
    });

    return { reviewId: review.id, linkId: link.id };
  }

  /**
   * Submission-level human help when chapter cannot be resolved to a seeded pool.
   * Review-only (no evidence link) so mastery / evidence counts stay clean.
   */
  async enqueueChapterUnresolved(input: {
    userId: string;
    submissionId: string;
    chapterLabel?: string | null;
    grade?: number | null;
    ncertClass?: string | null;
    resolveStatus: 'unresolved' | 'empty_chapter';
    chapterCode?: string | null;
    questionCount: number;
    /** Per-question unresolved (preferred). Omitted for rare submission-level fallbacks. */
    questionNumber?: string | null;
    attemptId?: string | null;
    worksheetQuestionId?: string | null;
    reasonCodeOverride?: string | null;
  }): Promise<{ reviewId: string }> {
    const reasonCode =
      input.reasonCodeOverride ??
      (input.resolveStatus === 'empty_chapter'
        ? 'UNKNOWN_CHAPTER_EMPTY_POOL'
        : 'UNKNOWN_CHAPTER');
    const qLabel = input.questionNumber ? `Q${input.questionNumber}` : 'this submission';
    const reviewTask =
      input.resolveStatus === 'empty_chapter'
        ? `${qLabel}: chapter resolved to ${input.chapterCode ?? '(unknown)'} but has no seeded ontology concepts. Seed the chapter catalog, then regrade/replay so mastery can update.`
        : `${qLabel}: could not map this question to a seeded chapter in the class curriculum. Fix ontology/chapter pick, then regrade/replay so mastery can update.`;

    const review = await this.prisma.ontologyTagReview.create({
      data: {
        userId: input.userId,
        submissionId: input.submissionId,
        attemptId: input.attemptId ?? undefined,
        proposedJson: {
          kind: 'CHAPTER_UNRESOLVED',
          reasonCode,
          resolveStatus: input.resolveStatus,
          chapterLabel: input.chapterLabel ?? null,
          chapterCode: input.chapterCode ?? null,
          grade: input.grade ?? null,
          ncertClass: input.ncertClass ?? null,
          questionCount: input.questionCount,
          questionNumber: input.questionNumber ?? null,
          attemptId: input.attemptId ?? null,
          worksheetQuestionId: input.worksheetQuestionId ?? null,
          reviewTask,
        } as Prisma.InputJsonValue,
      },
    });

    return { reviewId: review.id };
  }
}
