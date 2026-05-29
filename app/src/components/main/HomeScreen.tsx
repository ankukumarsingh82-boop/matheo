import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  ClipboardList,
  Download,
  PenSquare,
  Sparkles,
  Target,
} from 'lucide-react';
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
  fetchMentorMessage,
  fetchRecentMistakes,
  fetchReportCurrent,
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
import { usePwaInstall } from './usePwaInstall';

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
  const mentor = useQuery({ queryKey: ['mentor-home'], queryFn: fetchMentorMessage });
  const report = useQuery({ queryKey: ['report-current-home'], queryFn: fetchReportCurrent });
  const recentNotes = useQuery({ queryKey: ['wn-recent-home'], queryFn: () => fetchRecentMistakes(3) });
  const { canInstall, install, installed } = usePwaInstall();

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

  const masteryRows = [...(mastery.data ?? [])].sort((a, b) => b.value - a.value).slice(0, 4);
  const averageMastery = mastery.data?.length
    ? Math.round(mastery.data.reduce((sum, row) => sum + row.value, 0) / mastery.data.length)
    : 0;
  const reviewCount = mastery.data?.filter((row) => row.value < 60).length ?? 0;
  const monthLabels = Array.from({ length: 4 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (3 - index) * 21);
    return date.toLocaleDateString('en-IN', { month: 'short' }).toUpperCase();
  });

  const featuredPlan = today.data?.[0] ?? null;
  const queuePlans = today.data?.slice(1, 4) ?? [];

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

  const launchTiles = [
    {
      key: 'mastery',
      title: 'Open chapter map',
      body: 'Jump into the lesson graph and pick a chapter to tighten.',
      icon: BookOpen,
      action: () => navigate('/app/learn'),
    },
    {
      key: 'solve',
      title: 'Drop a question',
      body: 'Use the solver for hints, OCR, and next-practice direction.',
      icon: PenSquare,
      action: () => navigate('/app/solve'),
    },
    {
      key: 'mocks',
      title: 'Run a mock',
      body: 'Start a timed diagnostic or a quick chapter pressure test.',
      icon: ClipboardList,
      action: () => navigate('/app/mocks'),
    },
    {
      key: 'report',
      title: 'Check the week',
      body: 'See accuracy, study time, and where the next focus should land.',
      icon: BarChart3,
      action: () => navigate('/app/report'),
    },
  ];

  return (
    <AppScaffold footer={<TabBar />}>
      <AppTopBar
        name={userName}
        contextIcon={<Sparkles size={12} />}
        contextLabel={`${classLabel} Math`}
      />

      <div className="app-home-shell">
        <div className="app-home-main">
          <PageIntro
            className="app-home-intro"
            eyebrow={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}
            title={`Good morning, ${firstName}.`}
            description="Start from the right chapter, the right question, or the right timed pressure. Everything important should be one move away."
          />

          <div className="app-home-topgrid">
            <Card className="app-mission-card">
              <CardContent className="app-mission-card__content">
                <div className="app-mission-card__eyebrow">Study orchestration</div>
                <h2 className="app-mission-card__title">
                  Stop bouncing between tools.
                  <span> Recover weak ideas, solve in context, and test under pressure.</span>
                </h2>
                <p className="app-mission-card__description">
                  Matheo now behaves like a proper study operating system: the chapter map, solver, mocks, reports, and mistake loops are meant to feed each other.
                </p>
                <div className="app-mission-card__meta">
                  <Badge>NCERT aligned</Badge>
                  <Badge>{summary.data?.streakDays ?? 0} day streak</Badge>
                  <Badge>{summary.data?.todayGoalMinutes ?? 25}m target</Badge>
                  <Badge>{summary.data?.weeklyAccuracy ?? 0}% accuracy</Badge>
                </div>
              </CardContent>
            </Card>

            <Card className="app-command-card">
              <CardContent className="app-command-card__content">
                <SectionHeading meta="launch pad" title="Start from intent" />
                <div className="app-launch-grid">
                  {launchTiles.map((tile) => {
                    const Icon = tile.icon;
                    return (
                      <button key={tile.key} className="app-launch-tile" onClick={tile.action} type="button">
                        <div className="app-launch-tile__icon">
                          <Icon size={18} />
                        </div>
                        <div className="app-launch-tile__body">
                          <div className="app-launch-tile__title">{tile.title}</div>
                          <div className="app-launch-tile__text">{tile.body}</div>
                        </div>
                        <ArrowUpRight size={16} />
                      </button>
                    );
                  })}
                </div>
                {canInstall ? (
                  <button className="app-command-card__install" onClick={() => void install()} type="button">
                    <Download size={16} />
                    Install the PWA for standalone launch
                  </button>
                ) : installed ? (
                  <div className="app-command-card__install app-command-card__install--ready">
                    <Sparkles size={16} />
                    Standalone app already installed
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>

          <div className="app-grid-2 app-home-metrics">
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

          <Card className="app-session-board">
            <CardContent className="app-panel-stack">
              <SectionHeading meta={`${today.data?.length ?? 0} queued`} title="Today board" />
              {today.isLoading ? (
                <EmptyState description="Pulling your next lessons and reviews." title="Loading plan" />
              ) : featuredPlan ? (
                <div className="app-session-board__layout">
                  <button
                    className={`app-plan-feature${featuredPlan.type === 'review' ? ' app-plan-feature--alert' : ''}`}
                    onClick={() => openPlan(featuredPlan)}
                    type="button"
                  >
                    <div className="app-plan-feature__row">
                      <Badge variant={featuredPlan.type === 'review' ? 'warning' : 'secondary'}>{featuredPlan.tag}</Badge>
                      <span className="app-plan-feature__time">{featuredPlan.time}</span>
                    </div>
                    <div className="app-plan-feature__symbol">{planSymbol(featuredPlan.type)}</div>
                    <h3 className="app-plan-feature__title">{featuredPlan.title}</h3>
                    <p className="app-plan-feature__description">
                      {featuredPlan.reason || `${featuredPlan.unit} · continue from your last session`}
                    </p>
                    <div className="app-plan-feature__footer">
                      <span className="app-inline-metric">{featuredPlan.unit}</span>
                      <span className="app-plan-feature__cta">
                        Open
                        <ArrowRight size={14} />
                      </span>
                    </div>
                  </button>

                  <div className="app-plan-queue">
                    {queuePlans.length > 0 ? (
                      queuePlans.map((card, index) => (
                        <button key={`${card.title}-${index}`} className="app-plan-queue__item" onClick={() => openPlan(card)} type="button">
                          <div className="app-plan-queue__symbol">{planSymbol(card.type)}</div>
                          <div className="app-plan-queue__body">
                            <div className="app-plan-queue__row">
                              <span className="app-plan-queue__title">{card.title}</span>
                              <span className="app-plan-queue__time">{card.time}</span>
                            </div>
                            <div className="app-plan-queue__text">{card.reason || card.unit}</div>
                          </div>
                        </button>
                      ))
                    ) : (
                      <div className="app-plan-queue__empty">
                        <div className="app-plan-queue__empty-title">Only one strong recommendation right now</div>
                        <div className="app-plan-queue__empty-text">Complete it, then the next items will queue behind it.</div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="app-launch-grid">
                  {launchTiles.slice(0, 3).map((tile) => {
                    const Icon = tile.icon;
                    return (
                      <button key={tile.key} className="app-launch-tile app-launch-tile--empty" onClick={tile.action} type="button">
                        <div className="app-launch-tile__icon">
                          <Icon size={18} />
                        </div>
                        <div className="app-launch-tile__body">
                          <div className="app-launch-tile__title">{tile.title}</div>
                          <div className="app-launch-tile__text">{tile.body}</div>
                        </div>
                        <ArrowUpRight size={16} />
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="app-home-bottom-grid">
            <Card>
              <CardContent className="app-panel-stack">
                <SectionHeading meta={`${recentNotes.data?.length ?? 0} fresh`} title="Recent mistake loops" />
                {recentNotes.data && recentNotes.data.length > 0 ? (
                  <div className="app-home-note-list">
                    {recentNotes.data.slice(0, 3).map((note) => (
                      <button key={note.id} className="app-home-note" onClick={() => navigate('/app/notes')} type="button">
                        <div className="app-home-note__icon">
                          <Target size={16} />
                        </div>
                        <div className="app-home-note__body">
                          <div className="app-home-note__title">{note.unit}</div>
                          <div className="app-home-note__text">{note.insight}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    description="Solved questions that need review will show up here as soon as the loops begin."
                    title="No fresh mistakes yet"
                  />
                )}
                <Button onClick={() => navigate('/app/notes')} variant="secondary">
                  Review note library
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="app-panel-stack">
                <SectionHeading meta="weekly snapshot" title="Report preview" />
                <div className="app-home-report">
                  <div className="app-home-report__metric">
                    <span className="app-home-report__label">Study time</span>
                    <span className="app-home-report__value">{(report.data?.totalHours ?? 0).toFixed(1)}h</span>
                  </div>
                  <div className="app-home-report__metric">
                    <span className="app-home-report__label">Problems</span>
                    <span className="app-home-report__value">{report.data?.problemsSolved ?? 0}</span>
                  </div>
                  <div className="app-home-report__metric">
                    <span className="app-home-report__label">Accuracy</span>
                    <span className="app-home-report__value">{report.data?.accuracyPct ?? 0}%</span>
                  </div>
                </div>
                <div className="app-form-note">
                  Use the weekly view to decide whether you should spend the next block on chapter recovery, solver practice, or a mock.
                </div>
                <Button onClick={() => navigate('/app/report')} variant="secondary">
                  <BarChart3 size={16} />
                  Open weekly report
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>

        <div className="app-home-side">
          <Card className="app-mentor-card">
            <div className="app-mentor-card__eyebrow">AI mentor</div>
            <div className="app-mentor-card__quote">
              {mentor.data?.message
                ? `“${mentor.data.message.replace(/^"|"$/g, '')}”`
                : '“No study data this week yet. Pick a lane and let the system start shaping your next moves.”'}
            </div>
            <div className="app-mentor-card__meta">
              {mentor.data?.strength ?? 'Your strongest signals and next-goal brief will appear here once the week has enough evidence.'}
            </div>
          </Card>

          <Card className="app-pulse-card">
            <CardContent className="app-panel-stack">
              <SectionHeading meta={`${mastery.data?.length ?? 0} units`} title="Mastery pulse" />
              <div className="app-pulse-card__stats">
                <div className="app-pulse-card__stat">
                  <span className="app-pulse-card__label">Average</span>
                  <span className="app-pulse-card__value">{averageMastery}%</span>
                </div>
                <div className="app-pulse-card__stat">
                  <span className="app-pulse-card__label">Review queue</span>
                  <span className="app-pulse-card__value">{reviewCount}</span>
                </div>
                <div className="app-pulse-card__stat">
                  <span className="app-pulse-card__label">Target band</span>
                  <span className="app-pulse-card__value">{gradeBand(summary.data?.expectedGrade ?? null)}</span>
                </div>
              </div>

              {masteryRows.length > 0 ? (
                <div className="app-pulse-card__list">
                  {masteryRows.map((row) => (
                    <div key={row.unitId} className="app-pulse-card__row">
                      <div className="app-pulse-card__row-meta">
                        <span>{row.subject}</span>
                        <span>{row.value}%</span>
                      </div>
                      <Progress value={row.value} />
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  description="Finish a lesson, use the solver, or take a mock and the pulse board will start filling in."
                  title="Mastery is warming up"
                />
              )}
            </CardContent>
          </Card>

          <Card className="app-heatmap-card">
            <CardContent>
              <SectionHeading meta="12 weeks" title="Study rhythm" />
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

          <Card className="app-signal-card">
            <CardContent className="app-panel-stack">
              <SectionHeading meta="weekly read" title="Signals to act on" />
              <div className="app-focus-list">
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-primary)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Study time</div>
                    <div className="app-focus-item__meta">{`${(report.data?.totalHours ?? 0).toFixed(1)}h logged this week`}</div>
                  </div>
                </div>
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-accent)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Problems solved</div>
                    <div className="app-focus-item__meta">{`${report.data?.problemsSolved ?? 0} completed with ${report.data?.accuracyPct ?? 0}% accuracy`}</div>
                  </div>
                </div>
                <div className="app-focus-item">
                  <div className="app-focus-item__dot" style={{ background: 'var(--app-success)' }} />
                  <div className="app-focus-item__body">
                    <div className="app-focus-item__title">Next move</div>
                    <div className="app-focus-item__meta">Use the report when you want the system to explain what to do next, not just show numbers.</div>
                  </div>
                </div>
              </div>
              <Button onClick={() => navigate('/app/report')} variant="subtle">
                Open weekly report
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </AppScaffold>
  );
}
