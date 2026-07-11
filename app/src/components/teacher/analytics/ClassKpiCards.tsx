import type { ClassAnalyticsOverview } from '../../../lib/queries';
import { formatPct } from './StudentStatusBadge';

export default function ClassKpiCards({ kpis }: { kpis: ClassAnalyticsOverview['kpis'] }) {
  const cards = [
    {
      label: 'Need attention',
      value: String(kpis.studentsNeedingAttention),
      hint: 'Students flagged at-risk or watch',
    },
    {
      label: 'Class avg (4 wks)',
      value: formatPct(kpis.classAssignmentAveragePct),
      hint: 'Assignment score average',
    },
    {
      label: 'Syllabus progress',
      value: formatPct(kpis.syllabusProgressPct),
      hint: 'Course coverage',
    },
    {
      label: 'Pending submissions',
      value: String(kpis.pendingSubmissions),
      hint: 'Not yet submitted',
    },
  ];

  return (
    <div className="teacher-summary-grid">
      {cards.map((card) => (
        <article className="teacher-summary-card" key={card.label}>
          <div className="teacher-summary-card__label">{card.label}</div>
          <div className="teacher-summary-card__value">{card.value}</div>
          <div className="teacher-muted" style={{ fontSize: 12 }}>{card.hint}</div>
        </article>
      ))}
    </div>
  );
}
