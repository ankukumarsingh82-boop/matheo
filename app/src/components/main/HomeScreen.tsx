import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  BookOpen,
  Bot,
  Clock3,
  Flame,
  Library,
  PenSquare,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { fetchMe, fetchStreak } from '../../lib/queries';
import { AppScaffold } from './AppScaffold';
import { TabBar } from './TabBar';
import { getFirstName, getInitials } from '../../lib/user-name';

export function HomeScreen() {
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const streak = useQuery({ queryKey: ['streak'], queryFn: fetchStreak });

  const firstName = getFirstName(me.data?.name, 'friend');
  const initials = getInitials(me.data?.name);
  const streakDays = streak.data?.days ?? 0;

  const launchTiles = [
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
      </div>
    </AppScaffold>
  );
}
