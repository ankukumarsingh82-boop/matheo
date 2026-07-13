import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadAllStudentReports, downloadStudentReport } from '../../../reports/downloadReports';
import type { CandidateMarkResult } from '../../../types/wizard';
import TeacherGradingQuestionCards from '../../grading/TeacherGradingQuestionCards';
import type { TeacherGradingReportItem } from '../../../types/grading';

function toReportItems(result: CandidateMarkResult): TeacherGradingReportItem[] {
  return result.items.map((item) => ({
    questionNumber: item.questionNumber,
    prompt: item.question,
    awardedMarks: item.marking.awardedMarks,
    maxMarks: item.marking.totalMarks,
    feedback: item.marking.overallFeedback,
    markingRationale: item.marking.markingRationale,
    studentWork: item.extracted.studentWork,
    extractedAnswer: item.extracted.studentAnswer,
    strengths: item.marking.strengths,
    conceptualWeaknesses: item.marking.conceptualWeaknesses,
    improvementFocus: item.marking.improvementFocus,
    confidence: item.extracted.extractionConfidence ?? null,
    markingMode: item.marking.markingMode,
    stepResults: item.marking.stepResults,
    satisfiedSteps: item.marking.satisfiedSteps,
    missingSteps: item.marking.missingSteps,
  }));
}

export function GradeAssistCandidateResults({
  results,
  testName,
}: {
  results: CandidateMarkResult[];
  testName: string;
}) {
  if (!results.length) return null;

  return (
    <section className="teacher-stack">
      {results.length > 1 ? (
        <div className="teacher-inline-actions">
          <Button onClick={() => void downloadAllStudentReports(results, testName)} type="button" variant="outline">
            <Download size={14} />
            Download all PDFs
          </Button>
        </div>
      ) : null}

      {results.map((result) => (
        <article className="teacher-panel teacher-stack" key={result.candidateId}>
          <div className="teacher-section-head">
            <div>
              <h3>{result.candidateName}</h3>
              <p className="teacher-muted">
                Score: {result.totalAwarded}/{result.totalPossible}
              </p>
            </div>
            <Button
              onClick={() => void downloadStudentReport(result, testName)}
              type="button"
              variant="outline"
            >
              <Download size={14} />
              Download PDF
            </Button>
          </div>
          <TeacherGradingQuestionCards items={toReportItems(result)} />
        </article>
      ))}
    </section>
  );
}
