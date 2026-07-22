import type { TeacherStudentAnalytics } from '../../../lib/queries';
import { formatPct } from './StudentStatusBadge';

export default function StudentAtAGlance({ data }: { data: TeacherStudentAnalytics }) {
  const stats = [
    { label: 'Assignment avg', value: formatPct(data.summary.assignmentAveragePct) },
    { label: 'Pending work', value: String(data.summary.pendingSubmissions) },
  ];

  return (
    <section className="teacher-panel teacher-analytics-hero teacher-stack">
      <div className="teacher-summary-grid teacher-summary-grid--compact">
        {stats.map((stat) => (
          <div className="teacher-summary-card" key={stat.label}>
            <div className="teacher-summary-card__label">{stat.label}</div>
            <div className="teacher-summary-card__value">{stat.value}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
