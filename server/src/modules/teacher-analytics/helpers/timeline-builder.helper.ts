import type { TimelinePoint } from '../teacher-analytics.types';

function startOfWeek(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatWeekLabel(date: Date): string {
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function buildTimelineWeeks(weeks: number): Date[] {
  const now = startOfWeek(new Date());
  const result: Date[] = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const week = new Date(now);
    week.setDate(week.getDate() - i * 7);
    result.push(week);
  }
  return result;
}

export function buildTimelinePoints(
  weekStarts: Date[],
  assignmentScores: Array<{ date: Date; pct: number }>,
  practiceScores: Array<{ date: Date; pct: number }>,
): TimelinePoint[] {
  return weekStarts.map((weekStart) => {
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 7);

    const weekAssignments = assignmentScores.filter(
      (row) => row.date >= weekStart && row.date < weekEnd,
    );
    const weekPractice = practiceScores.filter(
      (row) => row.date >= weekStart && row.date < weekEnd,
    );

    const assignmentScorePct =
      weekAssignments.length > 0
        ? weekAssignments.reduce((sum, row) => sum + row.pct, 0) / weekAssignments.length
        : null;

    const practiceAccuracyPct =
      weekPractice.length > 0
        ? weekPractice.reduce((sum, row) => sum + row.pct, 0) / weekPractice.length
        : null;

    return {
      weekStart: weekStart.toISOString(),
      weekLabel: formatWeekLabel(weekStart),
      assignmentScorePct: assignmentScorePct != null ? Math.round(assignmentScorePct) : null,
      practiceAccuracyPct: practiceAccuracyPct != null ? Math.round(practiceAccuracyPct) : null,
    };
  });
}
