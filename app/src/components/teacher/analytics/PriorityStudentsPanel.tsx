import { Link } from 'react-router-dom';
import type { ClassAnalyticsOverview } from '../../../lib/queries';
import StudentStatusBadge from './StudentStatusBadge';

export default function PriorityStudentsPanel({
  classId,
  students,
}: {
  classId: string;
  students: ClassAnalyticsOverview['priorityStudents'];
}) {
  if (!students.length) {
    return (
      <div className="teacher-empty">
        No students need immediate attention right now.
      </div>
    );
  }

  return (
    <div className="teacher-analytics-list">
      {students.map((student) => (
        <article className="teacher-analytics-row" key={student.studentId}>
          <div className="teacher-analytics-row__top">
            <div className="teacher-stack" style={{ gap: 4 }}>
              <strong className="teacher-truncate">{student.name}</strong>
              <span className="teacher-muted teacher-truncate">{student.statusReason}</span>
            </div>
            <StudentStatusBadge status={student.studentStatus} />
          </div>
          <div className="teacher-analytics-row__actions">
            <Link
              className="teacher-button secondary"
              to={`/app/teacher/classes/${classId}/students/${student.studentId}`}
            >
              View student
            </Link>
          </div>
        </article>
      ))}
    </div>
  );
}
