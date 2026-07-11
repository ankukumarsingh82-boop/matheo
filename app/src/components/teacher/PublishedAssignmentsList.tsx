import { BarChart3, ClipboardCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { RecentPublication } from '../../lib/teacherRecentPublications';
import { formatRelativeTime } from '../../lib/teacherRecentPublications';

export default function PublishedAssignmentsList({
  classId,
  items,
}: {
  classId: string;
  items: RecentPublication[];
}) {
  if (!items.length) {
    return (
      <div className="teacher-empty">
        No worksheets published yet. Publish one from Make and publish worksheet.
      </div>
    );
  }

  return (
    <div className="teacher-recent-list">
      {items.map((item) => (
        <article className="teacher-recent-row" key={`${item.worksheetId}-${item.assignmentId}`}>
          <div className="teacher-recent-row__copy">
            <strong className="teacher-truncate">{item.title}</strong>
            <span className="teacher-muted">{formatRelativeTime(item.publishedAt)}</span>
          </div>
          <div className="teacher-action-group">
            <Link
              className="teacher-action-chip"
              to={`/app/teacher/classes/${classId}/assignments/${item.assignmentId}/grading`}
            >
              <ClipboardCheck size={14} />
              Grading hub
            </Link>
            <Link
              className="teacher-action-chip"
              to={`/app/teacher/classes/${classId}/assignments/${item.assignmentId}/performance`}
            >
              <BarChart3 size={14} />
              Class performance
            </Link>
          </div>
        </article>
      ))}
    </div>
  );
}
