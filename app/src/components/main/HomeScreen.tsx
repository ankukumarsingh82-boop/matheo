import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  BookOpen,
  Bot,
  Clock3,
  Flame,
  Library,
  PenSquare,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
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

  const launchTiles = [
    ...(me.data?.role === 'STUDENT' ? [{
      key: 'classes',
      title: 'Classes',
      icon: Users,
      action: () => navigate('/app/classes'),
    }] : []),
    {
      key: 'curriculum',
      title: 'Curriculum',
      icon: BookOpen,
      action: () => navigate('/app/learn'),
    },
    {
      key: 'drop-question',
      title: 'Drop a question',
      icon: PenSquare,
      action: () => navigate('/app/solve'),
    },
    {
      key: 'corrector',
      title: 'AI Corrector',
      icon: Bot,
      action: () => navigate('/app/corrector'),
    },
    {
      key: 'library',
      title: 'Library',
      icon: Library,
      action: () => navigate('/app/notes'),
    },
    {
      key: 'tests',
      title: 'Tests',
      icon: BarChart3,
      action: () => navigate('/app/mocks'),
    },
    {
      key: 'check-week',
      title: 'Check Week',
      icon: Clock3,
      action: () => navigate('/app/report'),
    },
  ];

  return (
    <AppScaffold footer={<TabBar profileInitials={initials} />}>
      <div className="stitch-page stitch-dashboard-page">
        <header className="stitch-page-header stitch-dashboard-header">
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
        </header>

        <div className="stitch-dashboard-tools">
          <div className="stitch-section-head stitch-section-head--plain">
            <h2>Quick Tools</h2>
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
                    <Icon size={30} strokeWidth={1.75} />
                  </span>
                  <span className="stitch-dashboard-launch-card__title">{tile.title}</span>
                </button>
              );
            })}
          </div>
        </div>

        {me.data?.role === 'STUDENT' && classPreview.length ? (
          <div className="stitch-dashboard-tools">
            <div className="stitch-section-head stitch-section-head--plain">
              <h2>Class Feed</h2>
            </div>
            <div className="stitch-dashboard-launch-grid">
              {classPreview.map((classRoom) => {
                const identity = deriveClassIdentity(classRoom);

                return (
                  <button
                    key={classRoom.id}
                    className="stitch-dashboard-launch-card"
                    onClick={() => navigate('/app/classes')}
                    type="button"
                  >
                    <span className="stitch-dashboard-launch-card__icon" aria-hidden="true">
                      <Users size={30} strokeWidth={1.75} />
                    </span>
                    <span className="stitch-dashboard-launch-card__title">{identity.className}</span>
                    <span className="stitch-dashboard-launch-card__subtitle">{identity.currentChapter}</span>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, width: '100%', alignItems: 'center' }}>
                      <Badge variant="outline">{classRoom.pendingAssignmentCount} pending</Badge>
                      <span style={{ color: 'var(--stitch-text-soft)', fontSize: 13 }}>{identity.chapterProgress ?? 0}%</span>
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
