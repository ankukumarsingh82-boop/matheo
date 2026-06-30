import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  Clock3,
  Flame,
  Library,
  PenSquare,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { fetchMe, fetchStreak, fetchStudentClasses } from '../../lib/queries';
import { AppScaffold } from './AppScaffold';
import { TabBar } from './TabBar';
import { getFirstName, getInitials } from '../../lib/user-name';
import { deriveClassIdentity } from '../../lib/teacherClassroom';

export function HomeScreen() {
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const streak = useQuery({ queryKey: ['streak'], queryFn: fetchStreak });
  const studentClasses = useQuery({
    queryKey: ['student-classes'],
    queryFn: fetchStudentClasses,
    enabled: me.data?.role === 'STUDENT',
  });

  const firstName = getFirstName(me.data?.name, 'friend');
  const initials = getInitials(me.data?.name);
  const streakDays = streak.data?.days ?? 0;
  const classPreview = (studentClasses.data ?? []).slice(0, 2);
  const joinedClasses = (studentClasses.data ?? []).length;
  const liveHomework = (studentClasses.data ?? []).reduce((sum, item) => sum + item.assignmentCount, 0);
  const pendingHomework = (studentClasses.data ?? []).reduce((sum, item) => sum + item.pendingAssignmentCount, 0);
  const spotlightClass = classPreview[0] ?? null;

  const launchTiles = [
    {
      key: 'curriculum',
      title: 'Curriculum',
      subtitle: 'Continue your chapter map',
      icon: BookOpen,
      action: () => navigate('/app/learn'),
    },
    {
      key: 'drop-question',
      title: 'Drop a question',
      subtitle: 'Get unstuck quickly',
      icon: PenSquare,
      action: () => navigate('/app/solve'),
    },
    {
      key: 'corrector',
      title: 'AI Corrector',
      subtitle: 'Review written solutions',
      icon: Bot,
      action: () => navigate('/app/corrector'),
    },
    {
      key: 'library',
      title: 'Library',
      subtitle: 'Notes, sheets, and references',
      icon: Library,
      action: () => navigate('/app/notes'),
    },
    {
      key: 'tests',
      title: 'Tests',
      subtitle: 'Mocks and scoreboards',
      icon: BarChart3,
      action: () => navigate('/app/mocks'),
    },
    {
      key: 'check-week',
      title: 'Check Week',
      subtitle: 'Track your recent pace',
      icon: Clock3,
      action: () => navigate('/app/report'),
    },
  ];

  return (
    <AppScaffold footer={<TabBar profileInitials={initials} />}>
      <div className="stitch-page stitch-dashboard-page">
        <header className="stitch-dashboard-hero">
          <div className="stitch-dashboard-hero__copy">
            <span className="stitch-dashboard-hero__eyebrow">Vedora workspace</span>
            <div className="stitch-dashboard-header__row">
              <h1>{`Welcome back, ${firstName}.`}</h1>
              <div className="stitch-dashboard-streak" aria-label={`${streakDays} day streak`}>
                <span className="stitch-dashboard-streak__label">Streak</span>
                <span className="stitch-dashboard-streak__icon" aria-hidden="true">
                  <Flame size={18} />
                </span>
                <span className="stitch-dashboard-streak__value">{streakDays}</span>
              </div>
            </div>
            <p className="stitch-dashboard-hero__lede">
              {spotlightClass
                ? `You are in ${joinedClasses} class${joinedClasses === 1 ? '' : 'es'} with ${pendingHomework} submission${pendingHomework === 1 ? '' : 's'} waiting.`
                : 'Continue your study rhythm with quick tools, live class work, and weekly checkpoints.'}
            </p>
            <div className="stitch-dashboard-hero__metrics">
              <div className="stitch-dashboard-hero__metric">
                <span>Joined classes</span>
                <strong>{joinedClasses}</strong>
              </div>
              <div className="stitch-dashboard-hero__metric">
                <span>Live homework</span>
                <strong>{liveHomework}</strong>
              </div>
              <div className="stitch-dashboard-hero__metric">
                <span>Need to submit</span>
                <strong>{pendingHomework}</strong>
              </div>
            </div>
          </div>

          <div className="stitch-dashboard-hero__spotlight">
            {spotlightClass ? (
              (() => {
                const identity = deriveClassIdentity(spotlightClass);

                return (
                  <button className="stitch-dashboard-spotlight-card" onClick={() => navigate('/app/classes')} type="button">
                    <div className="stitch-dashboard-spotlight-card__top">
                      <div>
                        <span className="stitch-dashboard-spotlight-card__label">Current class</span>
                        <strong>{identity.className}</strong>
                      </div>
                      <Badge variant="outline">{spotlightClass.pendingAssignmentCount} pending</Badge>
                    </div>
                    <div className="stitch-dashboard-spotlight-card__meta">
                      <span>{identity.subjectLabel}</span>
                      <span className="stitch-dashboard-spotlight-card__chapter">{identity.currentChapter}</span>
                    </div>
                    <div className="stitch-dashboard-spotlight-card__progress">
                      <div className="stitch-dashboard-spotlight-card__progress-head">
                        <span>{identity.currentTopic}</span>
                        <span>{identity.chapterProgress ?? 0}%</span>
                      </div>
                      <Progress value={identity.chapterProgress ?? 0} />
                    </div>
                    <span className="stitch-dashboard-spotlight-card__cta">
                      Open classes
                      <ArrowRight size={14} />
                    </span>
                  </button>
                );
              })()
            ) : (
              <div className="stitch-dashboard-spotlight-card stitch-dashboard-spotlight-card--empty">
                <span className="stitch-dashboard-spotlight-card__label">Today</span>
                <strong>Start a streak-worthy session</strong>
                <p>Open Curriculum, solve one hard question, and review your weekly report.</p>
              </div>
            )}
          </div>
        </header>

        <div className="stitch-dashboard-tools">
          <div className="stitch-section-head stitch-section-head--plain">
            <h2>Launchpad</h2>
          </div>
          <div className="stitch-dashboard-launch-grid">
            {launchTiles.map((tile) => {
              const Icon = tile.icon;

              return (
                <button
                  key={tile.key}
                  className="stitch-dashboard-launch-card"
                  onClick={tile.action}
                  type="button"
                >
                  <span className="stitch-dashboard-launch-card__icon" aria-hidden="true">
                    <Icon size={26} strokeWidth={1.8} />
                  </span>
                  <span className="stitch-dashboard-launch-card__title">{tile.title}</span>
                  <span className="stitch-dashboard-launch-card__subtitle">{tile.subtitle}</span>
                  <span className="stitch-dashboard-launch-card__cta">
                    Open
                    <ArrowRight size={14} />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {me.data?.role === 'STUDENT' && classPreview.length ? (
          <div className="stitch-dashboard-tools">
            <div className="stitch-section-head stitch-section-head--plain">
              <h2>Joined Classes</h2>
            </div>
            <div className="stitch-class-preview-grid">
              {classPreview.map((classRoom) => {
                const identity = deriveClassIdentity(classRoom);

                return (
                  <button
                    key={classRoom.id}
                    className="stitch-class-preview-card"
                    onClick={() => navigate('/app/classes')}
                    type="button"
                  >
                    <div className="stitch-class-preview-card__head">
                      <div style={{ minWidth: 0 }}>
                        <strong>{identity.className}</strong>
                        <div className="stitch-class-preview-card__meta">{identity.subjectLabel}</div>
                      </div>
                      <Badge variant="chip">{classRoom.pendingAssignmentCount} pending</Badge>
                    </div>
                    <div className="stitch-class-preview-card__chapter">{identity.currentChapter}</div>
                    <div className="stitch-class-preview-card__progress">
                      <div className="stitch-class-preview-card__progress-head">
                        <span>{identity.currentTopic}</span>
                        <span>{identity.chapterProgress ?? 0}%</span>
                      </div>
                      <Progress value={identity.chapterProgress ?? 0} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    </AppScaffold>
  );
}
