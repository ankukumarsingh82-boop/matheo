import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TeacherStudentAnalytics } from '../../lib/queries';

export default function StudentAnalyticsDrawer({ analytics }: { analytics: TeacherStudentAnalytics }) {
  const chartData = analytics.assignments.map((assignment) => ({
    name: assignment.title.slice(0, 16),
    score: assignment.maxMarks ? Math.round(((assignment.marksScored ?? 0) / assignment.maxMarks) * 100) : 0,
    copies: assignment.answerCopies.length,
  }));
  return (
    <div className="teacher-panel teacher-stack">
      <div className="teacher-panel-header">
        <div>
          <div className="teacher-eyebrow">Growth analytics</div>
          <h2>Assignment and mastery pulse</h2>
        </div>
      </div>
      <div style={{ height: 220, marginTop: 12 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(120,140,190,0.18)" />
            <XAxis dataKey="name" tick={{ fontSize: 11 }} />
            <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
            <Tooltip />
            <Line type="monotone" dataKey="score" stroke="#6a8cff" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
