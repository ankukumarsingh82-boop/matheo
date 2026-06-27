import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  ClipboardList,
  Clock3,
  Flame,
  LibraryBig,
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
          <p className="stitch-page-header__kicker">{`Socratic session: day ${Math.max(streakDays, 1)}`}</p>
        </header>

        <div className="stitch-dashboard-tools">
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
        </div>
      </div>
    </AppScaffold>
  );
}
