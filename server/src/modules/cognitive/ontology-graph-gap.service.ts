import { Injectable } from '@nestjs/common';
import {
  OntologyGraphGapEvidenceKind,
  OntologyGraphGapStatus,
  OntologyGraphGapSuggestedAction,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { EvidenceGraphSkill } from './ontology-evidence-polarity';

/** Mastery vias that mean the graph lacked a skill↔evidence edge. */
export const QUESTION_LEVEL_POLARITY_VIAS = new Set([
  'via question misconception evidence',
  'via question error evidence',
  'via strength evidence',
]);

export const GRAPH_GAP_PROMOTE_THRESHOLD = 3;

export function isQuestionLevelPolarityVia(via: string): boolean {
  return QUESTION_LEVEL_POLARITY_VIAS.has(via);
}

export type GraphGapEvidenceTarget = {
  evidenceKind: OntologyGraphGapEvidenceKind;
  evidenceId: string;
};

/**
 * Resolve what to wire for a question-level polarity fallback.
 * Error-codes-only (no tagged M/ST) → empty (nothing to wire yet).
 */
export function evidenceTargetsForQuestionLevelVia(input: {
  via: string;
  taggedMisconceptionIds: string[];
  taggedStrengthIds: string[];
}): GraphGapEvidenceTarget[] {
  if (input.via === 'via strength evidence') {
    return input.taggedStrengthIds.map((evidenceId) => ({
      evidenceKind: OntologyGraphGapEvidenceKind.STRENGTH,
      evidenceId,
    }));
  }
  if (
    input.via === 'via question misconception evidence' ||
    input.via === 'via question error evidence'
  ) {
    // Error-only: skip unless a tagged misc exists to attach.
    return input.taggedMisconceptionIds.map((evidenceId) => ({
      evidenceKind: OntologyGraphGapEvidenceKind.MISCONCEPTION,
      evidenceId,
    }));
  }
  return [];
}

export function pickSuggestedSkillId(input: {
  conceptId: string;
  taggedSkillIds: string[];
  skills: EvidenceGraphSkill[];
}): string | null {
  const underConcept = new Set(
    input.skills.filter((s) => s.conceptId === input.conceptId).map((s) => s.skillId),
  );
  for (const skillId of input.taggedSkillIds) {
    if (underConcept.has(skillId)) return skillId;
  }
  return null;
}

@Injectable()
export class OntologyGraphGapService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Upsert a gap occurrence. Replay of the same submission+question does not
   * inflate occurrenceCount. At N>=3 OPEN gaps without a review, enqueue GRAPH_GAP.
   */
  async recordQuestionLevelGap(input: {
    userId: string;
    conceptId: string;
    evidenceKind: OntologyGraphGapEvidenceKind;
    evidenceId: string;
    suggestedSkillId: string | null;
    submissionId: string;
    attemptId: string;
    questionNumber: string;
    samplePrompt?: string | null;
    sampleRationale?: string | null;
  }): Promise<{
    gapId: string;
    occurrenceCount: number;
    promoted: boolean;
    reviewId: string | null;
  }> {
    const suggestedAction = input.suggestedSkillId
      ? OntologyGraphGapSuggestedAction.LINK_EXISTING_SKILL
      : OntologyGraphGapSuggestedAction.CREATE_SKILL;
    const samplePrompt = (input.samplePrompt ?? '').slice(0, 500) || null;
    const sampleRationale = (input.sampleRationale ?? '').slice(0, 500) || null;

    const existing = await this.prisma.ontologyGraphGap.findUnique({
      where: {
        conceptId_evidenceKind_evidenceId: {
          conceptId: input.conceptId,
          evidenceKind: input.evidenceKind,
          evidenceId: input.evidenceId,
        },
      },
    });

    const sameEpisode =
      existing &&
      existing.lastSubmissionId === input.submissionId &&
      existing.lastQuestionNumber === input.questionNumber;

    let gap = existing;
    if (!gap) {
      gap = await this.prisma.ontologyGraphGap.create({
        data: {
          conceptId: input.conceptId,
          evidenceKind: input.evidenceKind,
          evidenceId: input.evidenceId,
          suggestedSkillId: input.suggestedSkillId,
          suggestedAction,
          occurrenceCount: 1,
          lastSubmissionId: input.submissionId,
          lastAttemptId: input.attemptId,
          lastQuestionNumber: input.questionNumber,
          samplePrompt,
          sampleRationale,
          status: OntologyGraphGapStatus.OPEN,
        },
      });
    } else if (sameEpisode) {
      gap = await this.prisma.ontologyGraphGap.update({
        where: { id: gap.id },
        data: {
          suggestedSkillId: input.suggestedSkillId ?? gap.suggestedSkillId,
          suggestedAction: input.suggestedSkillId
            ? OntologyGraphGapSuggestedAction.LINK_EXISTING_SKILL
            : gap.suggestedAction,
          lastAttemptId: input.attemptId,
          samplePrompt: samplePrompt ?? gap.samplePrompt,
          sampleRationale: sampleRationale ?? gap.sampleRationale,
        },
      });
    } else {
      gap = await this.prisma.ontologyGraphGap.update({
        where: { id: gap.id },
        data: {
          occurrenceCount: { increment: 1 },
          suggestedSkillId: input.suggestedSkillId ?? gap.suggestedSkillId,
          suggestedAction: input.suggestedSkillId
            ? OntologyGraphGapSuggestedAction.LINK_EXISTING_SKILL
            : gap.suggestedAction,
          lastSubmissionId: input.submissionId,
          lastAttemptId: input.attemptId,
          lastQuestionNumber: input.questionNumber,
          samplePrompt: samplePrompt ?? gap.samplePrompt,
          sampleRationale: sampleRationale ?? gap.sampleRationale,
        },
      });
    }

    if (
      gap.status === OntologyGraphGapStatus.OPEN &&
      !gap.reviewId &&
      gap.occurrenceCount >= GRAPH_GAP_PROMOTE_THRESHOLD
    ) {
      const review = await this.prisma.ontologyTagReview.create({
        data: {
          userId: input.userId,
          attemptId: input.attemptId,
          submissionId: input.submissionId,
          proposedJson: {
            kind: 'GRAPH_GAP',
            reviewTask:
              'Wire evidence to a skill under this concept (or create skill).',
            conceptId: gap.conceptId,
            evidenceKind: gap.evidenceKind,
            evidenceId: gap.evidenceId,
            suggestedAction: gap.suggestedAction,
            suggestedSkillId: gap.suggestedSkillId,
            occurrenceCount: gap.occurrenceCount,
            examples: [
              {
                submissionId: input.submissionId,
                questionNumber: input.questionNumber,
                promptPreview: samplePrompt ?? gap.samplePrompt,
              },
            ],
          } as Prisma.InputJsonValue,
        },
      });

      gap = await this.prisma.ontologyGraphGap.update({
        where: { id: gap.id },
        data: {
          status: OntologyGraphGapStatus.PROMOTED,
          reviewId: review.id,
        },
      });

      return {
        gapId: gap.id,
        occurrenceCount: gap.occurrenceCount,
        promoted: true,
        reviewId: review.id,
      };
    }

    return {
      gapId: gap.id,
      occurrenceCount: gap.occurrenceCount,
      promoted: false,
      reviewId: gap.reviewId,
    };
  }
}
