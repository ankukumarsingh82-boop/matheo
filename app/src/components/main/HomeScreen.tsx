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
  Sparkles,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { fetchMe, fetchStreak, fetchStudentClasses, fetchSubjects } from '../../lib/queries';
import { AppScaffold, AppTopBar } from './AppScaffold';
import { TabBar } from './TabBar';
import { getFirstName, getInitials } from '../../lib/user-name';
import { useSubject } from '../../context/SubjectContext';
import { DashboardAnnouncements } from './DashboardAnnouncements';

export function HomeScreen() {
  const navigate = useNavigate();
  const { setActiveSubjectSlug } = useSubject();

  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const streak = useQuery({ queryKey: ['streak'], queryFn: fetchStreak });
  const studentClasses = useQuery({
    queryKey: ['student-classes'],
    queryFn: fetchStudentClasses,
    enabled: me.data?.role === 'STUDENT',
  });
  const subjects = useQuery({
    queryKey: ['subjects'],
    queryFn: fetchSubjects,
    enabled: me.data?.role === 'STUDENT',
  });

  const firstName = getFirstName(me.data?.name, 'friend');
  const initials = getInitials(me.data?.name);
  const streakDays = streak.data?.days ?? 0;
  const allClasses = studentClasses.data ?? [];
  const allSubjects = subjects.data ?? [];
  const joinedClasses = allClasses.length;
  const liveHomework = allClasses.reduce((sum, item) => sum + item.assignmentCount, 0);
  const pendingHomework = allClasses.reduce((sum, item) => sum + item.pendingAssignmentCount, 0);
  const isStudent = me.data?.role === 'STUDENT';

  const openSubject = (slug: string) => {
    setActiveSubjectSlug(slug);
    navigate(`/app/subject/${slug}`);
  };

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
      <AppTopBar
        name={me.data?.name}
        trailing={isStudent ? <DashboardAnnouncements classes={allClasses} /> : undefined}
      />
      <div className="stitch-page stitch-dashboard-page">

        {/* Hero */}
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
              {joinedClasses > 0
                ? `You are in ${joinedClasses} class${joinedClasses === 1 ? '' : 'es'} with ${pendingHomework} submission${pendingHomework === 1 ? '' : 's'} waiting.`
                : 'Continue your study rhythm with quick tools, live class work, and weekly checkpoints.'}
            </p>
            {isStudent && (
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
            )}
          </div>
        </header>

        {/* Subject records come from the curriculum database. */}
        {isStudent && allSubjects.length > 0 && (
          <div className="stitch-dashboard-tools">
            <div className="stitch-section-head stitch-section-head--plain home-subject-head">
              <Sparkles size={16} />
              <h2>What subject today?</h2>
            </div>
            <div className="home-subject-grid">
              {allSubjects.map((subject) => {
                return (
                  <button
                    key={subject.id}
                    className="home-subject-card"
                    onClick={() => openSubject(subject.slug)}
                    type="button"
                    style={{ '--subject-color': subject.color } as React.CSSProperties}
                  >
                    <div className="home-subject-card__strip" style={{ background: subject.color }} />

                    <div className="home-subject-card__body">
                      <div className="home-subject-card__top">
                        <div className="home-subject-card__subject">
                          <span className="home-subject-card__dot" style={{ background: subject.color }} />
                          <span className="home-subject-card__subject-name">
                            {subject.available ? `${subject.chapterCount} chapters` : 'Coming soon'}
                          </span>
                        </div>
                      </div>

                      <strong className="home-subject-card__name">{subject.name}</strong>
                      <div className="home-subject-card__teacher">
                        {subject.description ?? 'Lessons and practice for this subject.'}
                      </div>

                      <span className="home-subject-card__cta">
                        {subject.available ? 'Open subject' : 'View status'} <ArrowRight size={13} />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Launchpad */}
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

      </div>
    </AppScaffold>
  );
}
