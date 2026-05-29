import { useQuery } from '@tanstack/react-query';
import { BarChart3, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  fetchAchievements,
  fetchMe,
  fetchMentorMessage,
  fetchNextFocus,
  fetchReportCurrent,
  fetchTimeVsAccuracy,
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

export function ReportScreen() {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const cur = useQuery({ queryKey: ['report-current'], queryFn: fetchReportCurrent });
  const tva = useQuery({ queryKey: ['tva'], queryFn: fetchTimeVsAccuracy });
  const nfx = useQuery({ queryKey: ['next-focus'], queryFn: fetchNextFocus });
  const ach = useQuery({ queryKey: ['achievements'], queryFn: fetchAchievements });
  const mentor = useQuery({ queryKey: ['mentor'], queryFn: fetchMentorMessage });

  const userName = (me.data?.name ?? 'Aarav').split(' ')[0];
  const today = new Date();
  const weekStart = new Date(today);
  weekStart.setDate(today.getDate() - today.getDay() + 1);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);
  const weekLabel = `${weekStart.getDate()}–${weekEnd.getDate()} ${weekEnd.toLocaleDateString('en-IN', { month: 'short' })}`;

  const width = 320;
  const height = 112;
  const padding = 18;
  const data = tva.data ?? [];
  const max = 100;
  const min = 40;
  const points = data.map((item, index) => {
    const x = padding + ((width - 2 * padding) * index) / Math.max(1, data.length - 1);
    const y = height - padding - ((Math.max(min, Math.min(max, item.accuracy)) - min) / (max - min)) * (height - 2 * padding);
    return [x, y, item.week] as const;
  });
  const path = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
  const barsMax = Math.max(8, ...data.map((item) => item.time));

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar contextIcon={<BarChart3 size={12} />} contextLabel="Weekly report" name={me.data?.name} />

      <PageIntro
        eyebrow={weekLabel}
        title="Weekly report"
        description={`Hello, ${userName}. This is the weekly operating brief: how much work happened, how accurate it was, and what the next block should actually focus on.`}
      />

      <div className="app-report-shell">
        <div className="app-report-main">
          <Card className="app-report-hero">
            <CardContent className="app-panel-stack">
              <div className="app-report-hero__row">
                <div className="app-report-hero__copy">
                  <span className="app-inline-metric">Week at a glance</span>
                  <h2 className="app-report-hero__title">Translate effort into decisions.</h2>
                  <p className="app-report-hero__description">
                    The report matters when it changes the next session. Numbers alone are not the goal; better next moves are.
                  </p>
                </div>
                <div className="app-report-hero__stats">
                  <div className="app-report-hero__stat">
                    <span className="app-inline-metric">Study time</span>
                    <strong>{`${(cur.data?.totalHours ?? 0).toFixed(1)}h`}</strong>
                  </div>
                  <div className="app-report-hero__stat">
                    <span className="app-inline-metric">Accuracy</span>
                    <strong>{`${cur.data?.accuracyPct ?? 0}%`}</strong>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="app-grid-2">
            <MetricPanel label="Study time" meta={cur.data ? `${cur.data.hoursDelta >= 0 ? '+' : '-'}${Math.abs(cur.data.hoursDelta).toFixed(1)}h vs last week` : 'Weekly total'} value={`${(cur.data?.totalHours ?? 0).toFixed(1)}h`} />
            <MetricPanel label="Problems" meta={cur.data ? `~${cur.data.problemsPerDay}/day` : 'Weekly pace'} value={`${cur.data?.problemsSolved ?? 0}`} />
            <MetricPanel label="Accuracy" meta={cur.data ? `${cur.data.accuracyDelta >= 0 ? '+' : '-'}${Math.abs(cur.data.accuracyDelta)}%` : 'Trend'} value={`${cur.data?.accuracyPct ?? 0}%`} />
            <MetricPanel label="AI score" meta={cur.data?.aiScore ? 'Learning signal' : 'No data yet'} value={cur.data?.aiScore ? `${cur.data.aiScore.toFixed(1)}/10` : '—'} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Time vs accuracy</CardTitle>
            </CardHeader>
            <CardContent>
              {data.length === 0 ? (
                <EmptyState description="Not enough weeks are tracked yet." title="No chart yet" />
              ) : (
                <>
                  <svg className="app-chart" viewBox="0 0 320 112">
                    {[40, 60, 80, 100].map((value) => {
                      const y = height - padding - ((value - min) / (max - min)) * (height - 2 * padding);
                      return (
                        <g key={value}>
                          <line x1="18" x2="302" y1={y} y2={y} stroke="rgba(44, 59, 55, 0.12)" strokeDasharray="3 4" />
                          <text className="app-sparkline-label" fill="var(--app-text-muted)" textAnchor="end" x="14" y={y + 3}>
                            {value}
                          </text>
                        </g>
                      );
                    })}
                    {data.map((item, index) => {
                      const x = padding + ((width - 2 * padding) * index) / Math.max(1, data.length - 1);
                      const barHeight = (item.time / barsMax) * (height - 2 * padding);
                      return <rect key={item.week} fill="rgba(212, 152, 56, 0.35)" height={barHeight} rx="3" width="20" x={x - 10} y={height - padding - barHeight} />;
                    })}
                    <path d={path} fill="none" stroke="var(--app-primary)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
                    {points.map(([x, y, week]) => (
                      <g key={week}>
                        <circle cx={x} cy={y} fill="#fff" r="3.5" stroke="var(--app-primary)" strokeWidth="2" />
                        <text className="app-sparkline-label" fill="var(--app-text-muted)" textAnchor="middle" x={x} y="108">
                          {week}
                        </text>
                      </g>
                    ))}
                  </svg>
                  <div className="app-inline-meta">
                    <Badge variant="chip">bars = time</Badge>
                    <Badge variant="chip">line = accuracy</Badge>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta={`${ach.data?.length ?? 0} unlocked`} title="Achievements" />
              {ach.data && ach.data.length > 0 ? (
                <div className="app-achievement-list">
                  {ach.data.map((item, index) => (
                    <div key={`${item.title}-${index}`} className="app-link-card__content" style={{ alignItems: 'center' }}>
                      <div className="app-link-card__icon" style={{ background: 'var(--app-accent-soft)', color: 'var(--app-text)' }}>
                        {item.icon}
                      </div>
                      <div className="app-link-card__body">
                        <div className="app-link-card__title">{item.title}</div>
                        <div className="app-link-card__description">{item.sub}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState description="Complete lessons, mocks, and review loops to start unlocking weekly milestones." title="No achievements yet" />
              )}
            </CardContent>
          </Card>
        </div>

        <div className="app-report-side">
          <Card className="app-mentor-card">
            <div className="app-mentor-card__eyebrow">From your AI mentor</div>
            <div className="app-mentor-card__quote">
              {mentor.data?.message
                ? `“${mentor.data.message.replace(/^"|"$/g, '')}”`
                : `“Welcome, ${userName}. Start practicing to unlock your first weekly mentor brief.”`}
            </div>
            <div className="app-mentor-card__meta">
              {mentor.data?.strength ? `Strength: ${mentor.data.strength}` : 'Strength and next-goal guidance appears here once the system has enough evidence.'}
            </div>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta={`${nfx.data?.length ?? 0} items`} title="Next focus" />
              {nfx.data && nfx.data.length > 0 ? (
                <div className="app-focus-list">
                  {nfx.data.map((item, index) => (
                    <div key={`${item.unit}-${index}`} className="app-focus-item">
                      <div className="app-focus-item__dot" style={{ background: item.color || 'var(--app-primary)' }} />
                      <div className="app-focus-item__body">
                        <div className="app-focus-item__title">{item.unit}</div>
                        <div className="app-focus-item__meta">{`${item.area} · ${item.impact}`}</div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState description="Your next concept focus will appear once the report has enough activity." title="No focus picks yet" />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="app-panel-stack">
              <SectionHeading meta="shareable" title="What this report is for" />
              <div className="app-form-note">
                Use this weekly snapshot to guide the next study block, review with a parent or teacher, and keep the solver and mock plan anchored to real weak spots.
              </div>
              <Button onClick={() => window.print()} variant="secondary">Print or save this view</Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppScaffold>
  );
}
