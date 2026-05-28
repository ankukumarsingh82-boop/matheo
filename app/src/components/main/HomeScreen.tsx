import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { track } from '../../lib/analytics';
import {
  fetchConceptLessonsForUnit,
  fetchDashboardSummary,
  fetchHeatmap,
  fetchMastery,
  fetchMe,
  fetchToday,
  type RecommendCard,
} from '../../lib/queries';
import {
  AppScaffold,
  AppTopBar,
  EmptyState,
  MetricPanel,
  PageIntro,
  SectionHeading,
} from './AppScaffold';
import { TabBar } from './TabBar';

const gradeLabels: Record<string, string> = {
  CLASS_7: 'Class 7',
  CLASS_8: 'Class 8',
  CLASS_9: 'Class 9',
  CLASS_10: 'Class 10',
  CLASS_11: 'Class 11',
  CLASS_12: 'Class 12',
};

function gradeBand(n: number | null) {
  if (n == null) return '—';
  if (n <= 1) return 'A1';
  if (n <= 2) return 'A2';
  if (n <= 3) return 'B1';
  if (n <= 4) return 'B2';
  if (n <= 5) return 'C1';
  if (n <= 6) return 'C2';
  if (n <= 7) return 'D';
  return 'E';
}

function planSymbol(type: string) {
  if (type === 'review') return '↺';
  if (type === 'mock') return '∑';
  if (type === 'practice') return 'f(x)';
  return '∫';
}

function heatLevel(intensity: number) {
  if (intensity >= 3) return 'level-3';
  if (intensity === 2) return 'level-2';
  if (intensity === 1) return 'level-1';
  return '';
}

export function HomeScreen() {
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const summary = useQuery({ queryKey: ['dashboard'], queryFn: fetchDashboardSummary });
  const heatmap = useQuery({ queryKey: ['heatmap', 12], queryFn: () => fetchHeatmap(12) });
  const today = useQuery({ queryKey: ['today'], queryFn: fetchToday });
  const mastery = useQuery({ queryKey: ['mastery'], queryFn: fetchMastery });

  useEffect(() => {
    if (!today.data) return;
    track('today.cards.shown', { count: today.data.length, tags: today.data.map((card) => card.tag) });
  }, [today.data]);

  const userName = me.data?.name ?? 'Aarav';
  const firstName = userName.split(' ')[0] || userName;
  const classLabel = gradeLabels[me.data?.gradeLevel ?? 'CLASS_11'] ?? 'Class 11';
  const heat = [...(heatmap.data ?? [])];

  while (heat.length < 84) {
    heat.push({ day: heat.length + 1, intensity: 0 });
  }

  const masteryRows = [...(mastery.data ?? [])]
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);
  const averageMastery = mastery.data?.length
    ? Math.round(mastery.data.reduce((sum, row) => sum + row.value, 0) / mastery.data.length)
    : 0;
  const reviewCount = mastery.data?.filter((row) => row.value < 60).length ?? 0;
  const monthLabels = Array.from({ length: 4 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (3 - index) * 21);
    return date.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase();
  });

  async function openPlan(card: RecommendCard) {
    track('today.card.click', {
      unitId: card.unitId,
      tag: card.tag,
      title: card.title,
      type: card.type,
    });

    if (!card.unitId) {
      navigate('/app/learn');
      return;
    }

    try {
      const lessons = await fetchConceptLessonsForUnit(card.unitId);
      const target = lessons.find((lesson) => !lesson.mastered) ?? lessons[0];
      if (target) {
        track('today.card.opened-lesson', { unitId: card.unitId, chapterCode: target.chapterCode });
        navigate(`/app/learn/${target.chapterCode}`);
        return;
      }
    } catch {}

    navigate('/app/learn');
  }

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar
        name={userName}
        contextIcon={<Sparkles size={12} />}
        contextLabel={`${classLabel} Math`}
      />

      <PageIntro
        eyebrow={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}
        title={`Good morning, ${firstName}.`}
        description="Your study rhythm, weak-topic recovery, and next chapter plan all live here."
      />

      <Card className="app-hero-card">
        <div className="app-hero-card__eyebrow">Today&apos;s trajectory</div>
        <div className="app-hero-card__title">Build mastery with smaller, smarter sessions.</div>
        <p className="app-hero-card__description">
          Keep your streak alive, pick one focus chapter, and let the solver turn fresh mistakes into practice.
        </p>
        <div className="app-hero-card__meta">
          <Badge>NCERT aligned</Badge>
          <Badge>{summary.data?.streakDays ?? 0} day streak</Badge>
          <Badge>{summary.data?.todayGoalMinutes ?? 25}m target</Badge>
        </div>
      </Card>

      <div className="app-grid-2">
        <MetricPanel
          label="Daily streak"
          meta={(summary.data?.streakDays ?? 0) >= 7 ? 'Momentum is working' : 'Start a streak today'}
          value={`${summary.data?.streakDays ?? 0}d`}
        />
        <MetricPanel
          label="Today"
          meta={(summary.data?.todayMinutes ?? 0) > 0 ? 'Logged already' : 'No study yet'}
          value={`${summary.data?.todayMinutes ?? 0}m`}
        />
        <MetricPanel
          label="Accuracy · 7d"
          meta={
            summary.data
              ? `${summary.data.weeklyAccuracyDelta >= 0 ? '+' : '-'}${Math.abs(summary.data.weeklyAccuracyDelta)} vs last week`
              : 'Weekly trend'
          }
          value={`${summary.data?.weeklyAccuracy ?? 0}%`}
        />
        <MetricPanel
          label="Predicted band"
          meta={summary.data?.expectedGradeFrom != null ? `from ${gradeBand(summary.data.expectedGradeFrom)}` : 'Take a mock'}
          value={gradeBand(summary.data?.expectedGrade ?? null)}
        />
      </div>

      <SectionHeading meta={`${today.data?.length ?? 0} cards`} title="Today’s plan" />
      {today.isLoading ? (
        <EmptyState description="Pulling your next lessons and reviews." title="Loading plan" />
      ) : today.data && today.data.length > 0 ? (
        <div className="app-list">
          {today.data.slice(0, 4).map((card, index) => {
            const isAlert = card.type === 'review';

            return (
              <Card
                key={`${card.title}-${index}`}
                className={`app-plan-card${isAlert ? ' app-plan-card--alert' : ''}`}
                onClick={() => openPlan(card)}
              >
                <CardContent className="app-plan-card__content">
                  <div className="app-plan-card__symbol">{planSymbol(card.type)}</div>
                  <div className="app-plan-card__body">
                    <div className="app-plan-card__row">
                      <Badge variant={isAlert ? 'warning' : 'secondary'}>{card.tag}</Badge>
                      <span className="app-plan-card__meta">{card.time}</span>
                    </div>
                    <div>
                      <h3 className="app-plan-card__title">{card.title}</h3>
                      <p className="app-plan-card__description">{card.reason || `${card.unit} · continue from your last session`}</p>
                    </div>
                    <div className="app-plan-card__footer">
                      <Button size="sm" variant={isAlert ? 'secondary' : 'subtle'}>
                        Open
                        <ArrowRight size={14} />
                      </Button>
                      <span className="app-inline-metric">{card.unit}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <EmptyState
          description="You can start with a concept lesson, a solver question, or a mock exam."
          title="No plan yet"
        />
      )}

      <SectionHeading meta={`${mastery.data?.length ?? 0} units`} title="Mastery pulse" />
      <Card className="app-subject-card">
        <CardContent className="app-stack">
          <div className="app-subject-card__stat-row">
            <div className="app-subject-card__stat">
              <span className="app-subject-card__stat-label">Average</span>
              <span className="app-subject-card__stat-value">{averageMastery}%</span>
            </div>
            <div className="app-subject-card__stat">
              <span className="app-subject-card__stat-label">Review zone</span>
              <span className="app-subject-card__stat-value">{reviewCount}</span>
            </div>
            <div className="app-subject-card__stat">
              <span className="app-subject-card__stat-label">Target</span>
              <span className="app-subject-card__stat-value">85%</span>
            </div>
          </div>

          {masteryRows.length > 0 ? (
            <div className="app-stack">
              {masteryRows.map((row) => (
                <div key={row.unitId} className="app-stack" style={{ gap: 8 }}>
                  <div className="app-section-heading" style={{ alignItems: 'center' }}>
                    <span className="app-section-heading__title" style={{ fontSize: 14 }}>{row.subject}</span>
                    <span className="app-section-heading__meta" style={{ color: row.value < 60 ? 'var(--app-danger)' : 'var(--app-primary)' }}>
                      {row.value}%
                    </span>
                  </div>
                  <Progress value={row.value} />
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              description="Your mastery bars will appear after you complete a few lessons or mocks."
              title="Mastery data is warming up"
            />
          )}
        </CardContent>
      </Card>

      <SectionHeading meta="12 weeks" title="12-week rhythm" />
      <Card className="app-heatmap-card">
        <CardContent>
          <div className="app-heatmap-card__grid">
            {heat.map((cell, index) => (
              <div
                key={`${cell.day}-${index}`}
                className={`app-heatmap-card__cell ${heatLevel(cell.intensity)}`.trim()}
              />
            ))}
          </div>
          <div className="app-heatmap-card__legend">
            {monthLabels.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
        </CardContent>
      </Card>
    </AppScaffold>
  );
}
