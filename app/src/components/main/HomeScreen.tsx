import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ClipboardList,
  Clock3,
  Flame,
  Goal,
  LibraryBig,
  PenSquare,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { track } from '../../lib/analytics';
import { ConsentPromptCard } from './ConsentPromptCard';
import {
  fetchConceptLessonsForUnit,
  fetchDashboardSummary,
  fetchMastery,
  fetchMe,
  fetchMentorMessage,
  fetchToday,
  type RecommendCard,
} from '../../lib/queries';
import { AppScaffold } from './AppScaffold';
import { TabBar } from './TabBar';
import { LearningHeatmap } from './ui/LearningHeatmap';
import { ProgressRing } from './ui/ProgressRing';
import { getDisplayName, getFirstName, getInitials } from '../../lib/user-name';

const gradeLabels: Record<string, string> = {
  CLASS_7: 'Class 7',
  CLASS_8: 'Class 8',
  CLASS_9: 'Class 9',
  CLASS_10: 'Class 10',
  CLASS_11: 'Class 11',
  CLASS_12: 'Class 12',
};

function compactText(text: string | null | undefined, max = 96) {
  if (!text) return '';
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max).replace(/[^\s]+$/, '').trim()}…`;
}

function formatPlanTitle(title: string | null | undefined, fallback: string | null | undefined) {
  const source = (title || fallback || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  if (!source) return 'Continue learning';

  const withoutClass = source.replace(/^class\s+\d+\s*[·.-]\s*/i, '');
  const cleaned = withoutClass.replace(/\s+weakness reinforcement$/i, '').trim();
  return cleaned || source;
}

function planSymbol(type: string) {
  if (type === 'review') return '↺';
  if (type === 'mock') return '∑';
  if (type === 'practice') return 'f(x)';
  return '∫';
}

export function HomeScreen() {
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const summary = useQuery({ queryKey: ['dashboard'], queryFn: fetchDashboardSummary });
  const today = useQuery({ queryKey: ['today'], queryFn: fetchToday });
  const mastery = useQuery({ queryKey: ['mastery'], queryFn: fetchMastery });
  const mentor = useQuery({ queryKey: ['mentor-home'], queryFn: fetchMentorMessage });

  useEffect(() => {
    if (!today.data) return;
    track('today.cards.shown', { count: today.data.length, tags: today.data.map((card) => card.tag) });
  }, [today.data]);

  const userName = getDisplayName(me.data?.name);
  const firstName = getFirstName(me.data?.name, 'friend');
  const initials = getInitials(me.data?.name);
  const classLabel = gradeLabels[me.data?.gradeLevel ?? 'CLASS_11'] ?? 'Class 11';
  const todayMinutes = summary.data?.todayMinutes ?? 0;
  const goalMinutes = summary.data?.todayGoalMinutes ?? 180;
  const goalPct = goalMinutes > 0 ? Math.min(100, Math.round((todayMinutes / goalMinutes) * 100)) : 0;
  const streakDays = summary.data?.streakDays ?? 0;
  const weeklyAccuracy = summary.data?.weeklyAccuracy ?? 0;
  const featuredPlan = today.data?.[0] ?? null;
  const queuePlans = today.data?.slice(1, 3) ?? [];
  const activityCount = mastery.data?.filter((row) => row.value > 0).length ?? 0;
  const quote = mentor.data?.message
    ? `“${mentor.data.message.replace(/^"+|"+$/g, '')}”`
    : '“The beautiful thing about learning is that no one can take it away from you.”';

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
        navigate(`/app/learn/${target.chapterCode}`);
        return;
      }
    } catch {
      navigate('/app/learn');
      return;
    }

    navigate('/app/learn');
  }

  const launchTiles = [
    {
      key: 'mastery',
      title: 'Chapter Map',
      body: 'Chapters and units.',
      icon: BookOpen,
      action: () => navigate('/app/learn'),
    },
    {
      key: 'solve',
      title: 'Drop Question',
      body: 'OCR and hints.',
      icon: PenSquare,
      action: () => navigate('/app/solve'),
    },
    {
      key: 'mocks',
      title: 'Tests',
      body: 'Timed exam run.',
      icon: ClipboardList,
      action: () => navigate('/app/mocks'),
    },
    {
      key: 'custom-paper',
      title: 'Custom Paper',
      body: 'Saved questions.',
      icon: LibraryBig,
      action: () => navigate('/app/mocks/custom-paper'),
    },
    {
      key: 'report',
      title: 'Check Week',
      body: 'Weekly signal.',
      icon: Clock3,
      action: () => navigate('/app/report'),
    },
  ];

  const fallbackCard = launchTiles[0];

  return (
    <AppScaffold footer={<TabBar profileInitials={initials} />}>
      <div className="stitch-page stitch-dashboard-page">
        <header className="stitch-page-header stitch-dashboard-header">
          <h1>{`Welcome back, ${firstName}.`}</h1>
          <p className="stitch-dashboard-header__quote">{quote}</p>
          <p className="stitch-page-header__kicker">{`Socratic session: day ${Math.max(streakDays, 1)}`}</p>
        </header>

        <div className="stitch-metric-row">
          <Card className="stitch-stat-card stitch-stat-card--goal">
            <CardContent className="stitch-stat-card__content">
              <div className="stitch-stat-card__icon stitch-stat-card__icon--ring">
                <ProgressRing label="" meta={`${todayMinutes}/${goalMinutes}m`} size={96} value={goalPct} />
              </div>
              <div className="stitch-stat-card__copy">
                <div className="stitch-stat-card__eyebrow">
                  <Goal size={13} />
                  Daily goal
                </div>
                <div className="stitch-stat-card__value">{`${Math.max(0, Math.round(todayMinutes / 60))}/${Math.max(1, Math.round(goalMinutes / 60))}h`}</div>
                <div className="stitch-stat-card__meta">{goalPct > 0 ? `${goalPct}% completed today` : 'Start a session to log time'}</div>
              </div>
            </CardContent>
          </Card>

          <Card className="stitch-stat-card">
            <CardContent className="stitch-stat-card__content stitch-stat-card__content--icon">
              <div className="stitch-stat-card__icon">
                <Flame size={20} />
              </div>
              <div className="stitch-stat-card__copy">
                <div className="stitch-stat-card__eyebrow">Streak</div>
                <div className="stitch-stat-card__value">{`${streakDays}d`}</div>
                <div className="stitch-stat-card__meta">
                  {streakDays > 0 ? `${streakDays} day${streakDays === 1 ? '' : 's'} in rhythm` : 'Build momentum with one solved question'}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="stitch-stat-card">
            <CardContent className="stitch-stat-card__content stitch-stat-card__content--icon">
              <div className="stitch-stat-card__icon">
                <Clock3 size={20} />
              </div>
              <div className="stitch-stat-card__copy">
                <div className="stitch-stat-card__eyebrow">Accuracy</div>
                <div className="stitch-stat-card__value">{`${weeklyAccuracy}%`}</div>
                <div className="stitch-stat-card__meta">
                  {weeklyAccuracy > 0 ? 'Checked against this week’s attempts' : 'Accuracy appears after solved work is graded'}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="stitch-dashboard-grid">
          <div className="stitch-dashboard-grid__main">
            <div className="stitch-section-head">
              <h2>Today&apos;s Plan</h2>
              <button onClick={() => navigate('/app/learn')} type="button">
                Map
              </button>
            </div>

            {featuredPlan ? (
              <article className="stitch-feature-card">
                <div className="stitch-feature-card__glow" />
                <span className="stitch-chip">{featuredPlan.tag}</span>
                <h3>{formatPlanTitle(featuredPlan.title, featuredPlan.unit)}</h3>
                <p>{compactText(featuredPlan.reason || `${featuredPlan.unit} · continue from your last session`)}</p>
                <button className="stitch-primary-button" onClick={() => openPlan(featuredPlan)} type="button">
                  Open
                  <ArrowRight size={16} />
                </button>
              </article>
            ) : (
              <article className="stitch-feature-card">
                <span className="stitch-chip">{classLabel}</span>
                <h3>{fallbackCard.title}</h3>
                <p>{fallbackCard.body}</p>
                <button className="stitch-primary-button" onClick={fallbackCard.action} type="button">
                  Open
                  <ArrowRight size={16} />
                </button>
              </article>
            )}

            <div className="stitch-queue-list">
              {queuePlans.length > 0 ? queuePlans.map((card, index) => (
                <button key={`${card.title}-${index}`} className="stitch-queue-item" onClick={() => openPlan(card)} type="button">
                  <div className="stitch-queue-item__symbol">{planSymbol(card.type)}</div>
                  <div className="stitch-queue-item__body">
                    <div className="stitch-queue-item__title">{formatPlanTitle(card.title, card.unit)}</div>
                    <div className="stitch-queue-item__meta">
                      {compactText(card.reason || card.unit, 52)}
                    </div>
                  </div>
                  <ArrowRight size={16} />
                </button>
              )) : (
                <button className="stitch-queue-item" onClick={() => navigate('/app/notes')} type="button">
                  <div className="stitch-queue-item__symbol">≠</div>
                  <div className="stitch-queue-item__body">
                    <div className="stitch-queue-item__title">Review notes</div>
                    <div className="stitch-queue-item__meta">Flagged notes.</div>
                  </div>
                  <ArrowRight size={16} />
                </button>
              )}
            </div>

            <ConsentPromptCard
              allowLabel="Turn on analytics"
              description="Allow weak-pattern tracking and weekly insight cards after you have already started exploring."
              kind="ANALYTICS"
              placement="home"
              title="Unlock learning analytics"
            />

            <Card className="stitch-consistency-card" style={{ marginTop: 16 }}>
              <CardContent className="stitch-consistency-card__content">
                <div className="stitch-section-head stitch-section-head--plain">
                  <h2>Personalize later</h2>
                </div>
                <p style={{ margin: 0, color: 'var(--ink-soft, #5c6b85)', lineHeight: 1.5 }}>
                  The diagnostic is optional now. Explore the app first, then run a baseline when you want deeper personalization.
                </p>
                <button
                  className="stitch-primary-button"
                  onClick={() => {
                    track('home.optional_diagnostic_click');
                    navigate('/app/mocks');
                  }}
                  type="button"
                >
                  Open diagnostic
                  <ArrowUpRight size={16} />
                </button>
              </CardContent>
            </Card>
          </div>

          <div className="stitch-dashboard-grid__side">
            <div className="stitch-section-head stitch-section-head--plain">
              <h2>Quick Tools</h2>
            </div>
            <div className="stitch-quick-grid">
              {launchTiles.map((tile) => {
                const Icon = tile.icon;

                return (
                  <button key={tile.key} className="stitch-tool-card" onClick={tile.action} type="button">
                    <div className="stitch-tool-card__icon">
                      <Icon size={20} />
                    </div>
                    <div className="stitch-tool-card__title">{tile.title}</div>
                  </button>
                );
              })}
            </div>

            <Card className="stitch-consistency-card">
              <CardContent className="stitch-consistency-card__content">
                <div className="stitch-section-head stitch-section-head--plain">
                  <h2>Consistency</h2>
                </div>
                <LearningHeatmap />
                <div className="stitch-consistency-card__meta">
                  {activityCount > 0 ? `${activityCount} units active this week` : 'Start solving to light the graph up'}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </AppScaffold>
  );
}
