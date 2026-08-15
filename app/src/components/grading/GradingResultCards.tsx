import StudentGradingReport from '../student/StudentGradingReport';
import type { StudentGradingResult } from '../../lib/queries';

type Report = NonNullable<StudentGradingResult['report']>;

export default function GradingResultCards({
  report,
  teacherNote,
  compact = false,
}: {
  report: Report;
  teacherNote?: string | null;
  compact?: boolean;
}) {
  return (
    <StudentGradingReport
      compact={compact}
      report={report}
      showStudentAnswer="always"
      teacherNote={teacherNote}
    />
  );
}
