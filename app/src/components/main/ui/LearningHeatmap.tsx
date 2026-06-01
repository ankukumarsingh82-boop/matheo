import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchActivityStats, fetchHeatmap } from '../../../lib/queries';

const WEEKS = 12;
const DAYS = WEEKS * 7;
const DAY_MS = 24 * 60 * 60 * 1000;

type HeatmapCell = {
  date: Date;
  level: number;
  value: number;
};

function toLevel(value: number, max: number) {
  if (value <= 0 || max <= 0) return 0;
  return Math.max(1, Math.min(5, Math.ceil((value / max) * 5)));
}

function startOfDay(date: Date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export function LearningHeatmap() {
  const heatmap = useQuery({
    queryKey: ['heatmap', WEEKS],
    queryFn: () => fetchHeatmap(WEEKS),
  });
  const activity = useQuery({
    queryKey: ['activity-stats'],
    queryFn: fetchActivityStats,
  });

  const graph = useMemo(() => {
    const rows = heatmap.data ?? [];
    const padded = Array.from({ length: DAYS }, (_, index) => {
      const rowIndex = index - (DAYS - rows.length);
      return rowIndex >= 0 ? rows[rowIndex]?.intensity ?? 0 : 0;
    });
    const max = Math.max(0, ...padded);
    const today = startOfDay(new Date());
    const firstTrackedDate = new Date(today.getTime() - (DAYS - 1) * DAY_MS);
    const leadingOffset = (firstTrackedDate.getDay() + 6) % 7;
    const cells: Array<HeatmapCell | null> = Array.from({ length: leadingOffset }, () => null);

    padded.forEach((value, index) => {
      cells.push({
        date: new Date(firstTrackedDate.getTime() + index * DAY_MS),
        value,
        level: toLevel(value, max),
      });
    });

    while (cells.length % 7 !== 0) {
      cells.push(null);
    }

    const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, index) =>
      cells.slice(index * 7, index * 7 + 7),
    );

    const monthLabels = weeks.map((week, index) => {
      const actual = week.find((cell): cell is HeatmapCell => cell != null);
      if (!actual) return '';
      if (index === 0) return actual.date.toLocaleDateString('en-IN', { month: 'short' });

      const previous = weeks[index - 1].find((cell): cell is HeatmapCell => cell != null);
      if (!previous) return '';

      return actual.date.getMonth() !== previous.date.getMonth()
        ? actual.date.toLocaleDateString('en-IN', { month: 'short' })
        : '';
    });

    return {
      monthLabels,
      weeks,
    };
  }, [heatmap.data]);

  const activeDays = useMemo(
    () =>
      graph.weeks
        .flat()
        .filter((cell): cell is HeatmapCell => cell != null)
        .filter((cell) => cell.value > 0).length,
    [graph],
  );
  const avgMinutes = activity.data?.avgMinutesPerDay ?? 0;
  const totalProblems = activity.data?.totalProblems ?? 0;
  const hasActivity = activeDays > 0;

  if (heatmap.isError) {
    return <div className="app-learning-heatmap__empty">Activity history is unavailable right now.</div>;
  }

  return (
    <div className="app-learning-heatmap">
      <div className="app-learning-heatmap__summary">
        <div className="app-learning-heatmap__pill">
          <strong>{activeDays}</strong>
          <span>active days</span>
        </div>
        <div className="app-learning-heatmap__pill">
          <strong>{avgMinutes}m</strong>
          <span>avg / day</span>
        </div>
        <div className="app-learning-heatmap__pill">
          <strong>{totalProblems}</strong>
          <span>problems solved</span>
        </div>
      </div>

      <div className="app-learning-heatmap__board">
        <div className="app-learning-heatmap__months" aria-hidden="true">
          <span />
          {graph.monthLabels.map((label, index) => (
            <span key={`${label}-${index}`}>{label}</span>
          ))}
        </div>

        <div className="app-learning-heatmap__graph" aria-label="Learning activity over the last 12 weeks">
          <div className="app-learning-heatmap__weekdays" aria-hidden="true">
            <span>Mon</span>
            <span />
            <span>Wed</span>
            <span />
            <span>Fri</span>
            <span />
            <span />
          </div>

          <div className="app-learning-heatmap__weeks">
            {graph.weeks.map((week, weekIndex) => (
              <div key={weekIndex} className="app-learning-heatmap__week">
                {week.map((cell, dayIndex) =>
                  cell ? (
                    <span
                      key={`${weekIndex}-${dayIndex}`}
                      className="app-learning-heatmap__cell"
                      data-level={cell.level}
                      title={`${cell.date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}: ${cell.value > 0 ? `${cell.value} activity points` : 'No activity'}`}
                    />
                  ) : (
                    <span key={`${weekIndex}-${dayIndex}`} className="app-learning-heatmap__cell app-learning-heatmap__cell--empty" />
                  ),
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="app-learning-heatmap__footer">
        <div className="app-learning-heatmap__legend" aria-hidden="true">
          <span>Less</span>
          {[0, 1, 2, 3, 4, 5].map((level) => (
            <i key={level} data-level={level} />
          ))}
          <span>More</span>
        </div>
        <span>{hasActivity ? '12-week view' : 'Start solving'}</span>
      </div>

      {!hasActivity ? (
        <div className="app-learning-heatmap__empty">Consistency will show up here after the first few study days.</div>
      ) : null}
    </div>
  );
}
