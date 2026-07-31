import type { StudentGradingResult } from '../lib/queries';
import { sortByQuestionNumber } from '../lib/grading/compare-question-numbers';
import type { CandidateMarkResult } from '../types/wizard';

export function toCandidateMarkResult(
  data: Pick<StudentGradingResult, 'report' | 'marksScored' | 'maxMarks'>,
  studentName: string,
  studentId: string,
): CandidateMarkResult | null {
  if (!data.report) return null;

  return {
    candidateId: studentId,
    candidateName: studentName,
    totalAwarded: data.marksScored ?? data.report.scoreEarned,
    totalPossible: data.maxMarks ?? data.report.scorePossible,
    items: sortByQuestionNumber(data.report.items).map((item, index) => ({
      index,
      questionNumber: item.questionNumber,
      question: item.prompt ?? `Question ${item.questionNumber}`,
      extracted: {
        studentWork: item.studentWork ?? null,
        studentAnswer: item.extractedAnswer ?? null,
        hasStudentWork: Boolean(item.studentWork?.trim()),
        extractionConfidence: item.confidence ?? null,
      },
      marking: {
        awardedMarks: item.awardedMarks ?? 0,
        totalMarks: item.maxMarks,
        finalAnswerCorrect: null,
        overallFeedback: item.feedback,
        markingRationale: item.markingRationale ?? '',
        strengths: item.strengths ?? [],
        conceptualWeaknesses: (item.conceptualWeaknesses ?? []).map((weakness) => ({
          area: weakness.area,
          description: weakness.description,
          severity: weakness.severity,
          evidence: weakness.evidence ?? '',
          remediation: weakness.remediation ?? '',
        })),
        improvementFocus: item.improvementFocus ?? data.report!.improvementFocus,
      },
      message: item.feedback,
    })),
  };
}
