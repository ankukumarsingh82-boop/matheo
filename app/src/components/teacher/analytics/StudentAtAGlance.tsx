import type { TeacherStudentAnalytics } from '../../../lib/queries';
import StudentStatusBadge, { formatPct } from './StudentStatusBadge';

export default function StudentAtAGlance({ data }: { data: TeacherStudentAnalytics }) {
  const stats = [
    { label: 'Assignment avg', value: formatPct(data.summary.assignmentAveragePct) },
    { label: 'Practice accuracy', value: formatPct(data.summary.practiceAccuracyPct) },
    { label: 'Concepts at risk', value: String(data.summary.conceptsAtRisk) },
    { label: 'Pending work', value: String(data.summary.pendingSubmissions) },
  ];

  return (
    <section className="teacher-panel teacher-analytics-hero teacher-stack">
      <div className="teacher-analytics-row__top">
        <div className="teacher-stack" style={{ gap: 6 }}>
          <h1 style={{ margin: 0 }}>{data.student.name}</h1>
          <p className="teacher-muted teacher-truncate">{data.student.email}</p>
        </div>
        <StudentStatusBadge status={data.summary.studentStatus} />
      </div>

      <p className="teacher-analytics-narrative">{data.narrative}</p>

      <div className="teacher-summary-grid teacher-summary-grid--compact">
        {stats.map((stat) => (
          <div className="teacher-summary-card" key={stat.label}>
            <div className="teacher-summary-card__label">{stat.label}</div>
            <div className="teacher-summary-card__value">{stat.value}</div>
          </div>
        ))}
      </div>

      <p className="teacher-muted" style={{ fontSize: 12 }}>{data.dataFootnote}</p>
    </section>
  );
}
