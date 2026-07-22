import { BarChart3, Users } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import TeacherShell from '../components/teacher/TeacherShell';

export default function TeacherClassAnalyticsPage() {
  const { classId = '' } = useParams();

  return (
    <TeacherShell backLabel="Back to class" backTo={`/app/teacher/classes/${classId}`} title="Class analytics">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Class Analytics</h1>
            <p className="teacher-muted">Open the student roster or published worksheets for this class.</p>
          </div>
          <div className="teacher-action-group">
            <Link className="teacher-button secondary" to={`/app/teacher/classes/${classId}`}>
              Back to class hub
            </Link>
          </div>
        </div>

        <div className="teacher-analytics-hub">
          <Link className="teacher-hub-card teacher-analytics-hub__card" to={`/app/teacher/classes/${classId}/students`}>
            <span className="teacher-hub-card__icon">
              <Users size={28} />
            </span>
            <strong>View all students</strong>
            <span className="teacher-muted">Open the class roster and each student’s analytics.</span>
          </Link>

          <Link
            className="teacher-hub-card teacher-analytics-hub__card"
            to={`/app/teacher/classes/${classId}/published-assignments`}
          >
            <span className="teacher-hub-card__icon">
              <BarChart3 size={28} />
            </span>
            <strong>View published assignments</strong>
            <span className="teacher-muted">Open grading hub or class performance for each worksheet.</span>
          </Link>
        </div>
      </div>
    </TeacherShell>
  );
}
