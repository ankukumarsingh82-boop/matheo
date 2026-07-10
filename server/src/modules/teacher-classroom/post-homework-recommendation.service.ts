import { Injectable } from '@nestjs/common';
import type { GradingSummary } from '../assignment-grading/grading-summary.builder';

export type PostHomeworkRecommendationType =
  | 'rework_question'
  | 'concept_drill'
  | 'error_pattern_drill';

export type PostHomeworkRecommendationConfidence = 'high' | 'medium';

export type ReworkQuestionPayload = {
  questionNumber: string;
  focus: string;
  awarded: number | null;
  max: number;
};

export type ConceptDrillPayload = {
  conceptCode: string;
  conceptName: string;
  questionCount: number;
};

export type ErrorPatternDrillPayload = {
  errorCode: string;
  summary: string;
  questionCount: number;
};

export type PostHomeworkRecommendation =
  | {
      type: 'rework_question';
      label: string;
      reason: string;
      confidence: PostHomeworkRecommendationConfidence;
      payload: ReworkQuestionPayload;
    }
  | {
      type: 'concept_drill';
      label: string;
      reason: string;
      confidence: PostHomeworkRecommendationConfidence;
      payload: ConceptDrillPayload;
    }
  | {
      type: 'error_pattern_drill';
      label: string;
      reason: string;
      confidence: PostHomeworkRecommendationConfidence;
      payload: ErrorPatternDrillPayload;
    };

export type PostHomeworkRecommendationInput = {
  assignmentTitle: string;
  gradingSummary: GradingSummary | null;
  nextOpportunity: string;
  questionGrades: Array<{
    questionNumber: string;
    awardedMarks: number | null;
    maxMarks: number;
    marking: unknown;
  }>;
  /** Set when homework capture has updated mastery/error-pattern evidence. */
  masteryCaptureReady: boolean;
};

type RevisitCandidate = {
  questionNumber: string;
  awarded: number | null;
  max: number;
  focus: string;
};

const MAX_RECOMMENDATIONS = 2;
const MIN_REWORK_FOCUS_LENGTH = 12;

function buildRevisitCandidates(input: {
  gradingSummary: GradingSummary | null;
  questionGrades: PostHomeworkRecommendationInput['questionGrades'];
  nextOpportunity: string;
}): RevisitCandidate[] {
  const fromSummary = (input.gradingSummary?.lostMarks ?? []).map((item) => ({
    questionNumber: item.questionNumber,
    awarded: item.awarded,
    max: item.max,
    focus: item.reason?.trim() || input.nextOpportunity,
  }));

  if (fromSummary.length > 0) {
    return fromSummary.slice(0, 6);
  }

  return input.questionGrades
    .filter((item) => item.awardedMarks == null || item.awardedMarks < item.maxMarks)
    .map((item) => {
      const marking = item.marking as { improvementFocus?: string } | null;
      return {
        questionNumber: item.questionNumber,
        awarded: item.awardedMarks,
        max: item.maxMarks,
        focus: marking?.improvementFocus?.trim() || input.nextOpportunity,
      };
    })
    .slice(0, 6);
}

/**
 * Evidence-backed post-homework actions. Returns an empty list when data quality
 * is insufficient — reflection stays mindset-only until recommendations are reliable.
 */
@Injectable()
export class PostHomeworkRecommendationService {
  recommend(input: PostHomeworkRecommendationInput): PostHomeworkRecommendation[] {
    const recommendations: PostHomeworkRecommendation[] = [];

    const rework = this.recommendReworkQuestion(input);
    if (rework) recommendations.push(rework);

    // Concept and error-pattern drills require mastery capture + concept resolution.
    if (input.masteryCaptureReady) {
      // Reserved for phase 2: concept_drill and error_pattern_drill from grade card.
    }

    return recommendations.slice(0, MAX_RECOMMENDATIONS);
  }

  private recommendReworkQuestion(
    input: PostHomeworkRecommendationInput,
  ): PostHomeworkRecommendation | null {
    const candidates = buildRevisitCandidates({
      gradingSummary: input.gradingSummary,
      questionGrades: input.questionGrades,
      nextOpportunity: input.nextOpportunity,
    });

    const top = candidates.find((item) => item.focus.trim().length >= MIN_REWORK_FOCUS_LENGTH);
    if (!top) return null;

    return {
      type: 'rework_question',
      label: `Rework Question ${top.questionNumber}`,
      reason: top.focus,
      confidence: 'high',
      payload: {
        questionNumber: top.questionNumber,
        focus: top.focus,
        awarded: top.awarded,
        max: top.max,
      },
    };
  }
}
