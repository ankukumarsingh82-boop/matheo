import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ClassAnalyticsOverview } from '../../../lib/queries';

export default function ClassWeakConceptsChart({
  concepts,
}: {
  concepts: ClassAnalyticsOverview['classWeakConcepts'];
}) {
  if (!concepts.length) {
    return <div className="teacher-empty">No weak concepts detected across the class yet.</div>;
  }

  const chartData = concepts.map((concept) => ({
    name: concept.name.length > 18 ? `${concept.name.slice(0, 16)}…` : concept.name,
    mastery: Math.round(concept.averageMasteryPct),
    fullName: concept.name,
    below: concept.studentsBelowThreshold,
  }));

  return (
    <div className="teacher-analytics-chart" style={{ height: 220 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} layout="vertical" margin={{ left: 8, right: 16, top: 8, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--teacher-border)" horizontal={false} />
          <XAxis type="number" domain={[0, 100]} tick={{ fill: 'var(--teacher-muted)', fontSize: 12 }} />
          <YAxis
            type="category"
            dataKey="name"
            width={100}
            tick={{ fill: 'var(--teacher-muted)', fontSize: 12 }}
          />
          <Tooltip
            contentStyle={{
              background: 'var(--teacher-surface)',
              border: '1px solid var(--teacher-border)',
              borderRadius: 8,
            }}
            formatter={(value: number) => [`${value}%`, 'Class avg mastery']}
            labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName ?? ''}
          />
          <Bar dataKey="mastery" fill="var(--teacher-warning)" radius={[0, 6, 6, 0]} barSize={18} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
