import { Bar, BarChart, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import type { TeacherStudentAnalytics } from '../../lib/queries';

export default function StudentAnalyticsDrawer({ analytics }: { analytics: TeacherStudentAnalytics }) {
  const chartData = analytics.assignments.map((assignment) => ({
    name: assignment.title.slice(0, 14),
    score: assignment.maxMarks ? Math.round(((assignment.marksScored ?? 0) / assignment.maxMarks) * 100) : 0,
  }));
  return (
    <div className="teacher-panel">
      <h2>Growth Analytics</h2>
      <div style={{ height: 220, marginTop: 12 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData}>
            <XAxis dataKey="name" tick={{ fontSize: 11 }} />
            <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
            <Bar dataKey="score" fill="#1d74ff" radius={[8, 8, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
