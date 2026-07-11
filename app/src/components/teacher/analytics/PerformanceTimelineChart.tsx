import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchTeacherStudentTimeline } from '../../../lib/queries';

export default function PerformanceTimelineChart({
  classId,
  studentId,
}: {
  classId: string;
  studentId: string;
}) {
  const [weeks, setWeeks] = useState(8);
  const timeline = useQuery({
    queryKey: ['teacher-student-timeline', classId, studentId, weeks],
    queryFn: () => fetchTeacherStudentTimeline(classId, studentId, weeks),
    enabled: !!classId && !!studentId,
  });

  if (timeline.isLoading) {
    return <div className="teacher-empty">Loading performance trend…</div>;
  }

  if (timeline.error) {
    return <div className="teacher-empty">Could not load performance trend.</div>;
  }

  const points = timeline.data?.points ?? [];
  const hasData = points.some(
    (point) => point.assignmentScorePct != null || point.practiceAccuracyPct != null,
  );

  return (
    <div className="teacher-stack">
      <div className="teacher-filter-chips">
        {[4, 8, 12].map((option) => (
          <button
            className={`teacher-filter-chip${weeks === option ? ' active' : ''}`}
            key={option}
            onClick={() => setWeeks(option)}
            type="button"
          >
            {option} weeks
          </button>
        ))}
      </div>

      {hasData ? (
        <div className="teacher-analytics-chart" style={{ height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--teacher-border)" />
              <XAxis dataKey="weekLabel" tick={{ fill: 'var(--teacher-muted)', fontSize: 12 }} />
              <YAxis domain={[0, 100]} tick={{ fill: 'var(--teacher-muted)', fontSize: 12 }} />
              <Tooltip
                contentStyle={{
                  background: 'var(--teacher-surface)',
                  border: '1px solid var(--teacher-border)',
                  borderRadius: 8,
                }}
                formatter={(value) => [
                  value != null && typeof value === 'number' ? `${value}%` : '—',
                  'Score',
                ]}
              />
              <Legend
                formatter={(value) => (value === 'assignmentScorePct' ? 'Assignments' : 'Practice')}
              />
              <Line
                type="monotone"
                dataKey="assignmentScorePct"
                stroke="var(--teacher-primary)"
                strokeWidth={2}
                dot={{ r: 3 }}
                connectNulls
              />
              <Line
                type="monotone"
                dataKey="practiceAccuracyPct"
                stroke="var(--teacher-success)"
                strokeWidth={2}
                dot={{ r: 3 }}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="teacher-empty">Not enough activity yet to show a trend.</div>
      )}
    </div>
  );
}
