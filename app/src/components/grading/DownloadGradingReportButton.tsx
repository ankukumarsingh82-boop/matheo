import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { downloadStudentReport } from '../../reports/downloadReports';
import { toCandidateMarkResult } from '../../reports/gradingReportAdapter';
import type { StudentGradingResult } from '../../lib/queries';

export function DownloadGradingReportButton({
  result,
  studentName,
  studentId,
  label = 'Download graded report (PDF)',
  variant = 'outline' as const,
}: {
  result: Pick<StudentGradingResult, 'report' | 'marksScored' | 'maxMarks' | 'assignmentTitle'>;
  studentName: string;
  studentId: string;
  label?: string;
  variant?: 'outline' | 'default' | 'ghost';
}) {
  const handleDownload = async () => {
    const candidate = toCandidateMarkResult(result, studentName, studentId);
    if (!candidate) return;
    await downloadStudentReport(candidate, result.assignmentTitle);
  };

  if (!result.report) return null;

  return (
    <Button onClick={() => void handleDownload()} type="button" variant={variant}>
      <Download size={14} />
      {label}
    </Button>
  );
}
