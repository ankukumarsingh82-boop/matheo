import { Bar, BarChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import type { TeacherStudentAnalytics } from '../../lib/queries';

export default function StudentAnalyticsDrawer({ analytics }: { analytics: TeacherStudentAnalytics }) {
  const chartData = analytics.assignments.map((assignment) => ({
    name: assignment.title.slice(0, 14),
    score: assignment.maxMarks ? Math.round(((assignment.marksScored ?? 0) / assignment.maxMarks) * 100) : 0,
  }));
  return (
    <section className="teacher-panel teacher-stack">
      <div className="teacher-section-head">
        <div>
          <h2>Performance trend</h2>
          <p className="teacher-muted">Marks converted to percentages across available assignment history.</p>
        </div>
      </div>
      <div style={{ height: 240 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData}>
            <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#96a0bf' }} axisLine={false} tickLine={false} />
            <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#96a0bf' }} axisLine={false} tickLine={false} />
            <Bar dataKey="score" fill="var(--teacher-primary)" radius={[8, 8, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
