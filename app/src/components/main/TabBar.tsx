import { BookOpen, ClipboardList, Home, NotebookText, PenSquare, UserRound } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';

type TabId = 'home' | 'learn' | 'solve' | 'notes' | 'mocks' | 'me';

const tabs: Array<{
  id: TabId;
  label: string;
  path: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: 'Home', path: '/app', icon: Home },
  { id: 'learn', label: 'Mastery', path: '/app/learn', icon: BookOpen },
  { id: 'solve', label: 'Solve', path: '/app/solve', icon: PenSquare },
  { id: 'notes', label: 'Notes', path: '/app/notes', icon: NotebookText },
  { id: 'mocks', label: 'Mocks', path: '/app/mocks', icon: ClipboardList },
  { id: 'me', label: 'Me', path: '/app/me', icon: UserRound },
];

export function TabBar() {
  const navigate = useNavigate();
  const location = useLocation();

  const active: TabId =
    location.pathname.startsWith('/app/learn') ? 'learn'
      : location.pathname.startsWith('/app/solve') || location.pathname.startsWith('/app/helper') ? 'solve'
        : location.pathname.startsWith('/app/notes') ? 'notes'
          : location.pathname.startsWith('/app/mocks') ? 'mocks'
            : location.pathname.startsWith('/app/me') ? 'me'
              : 'home';

  return (
    <nav className="app-bottom-nav" aria-label="Primary">
      <div className="app-bottom-nav__desktop-brand">
        <div className="app-bottom-nav__brand-wordmark">Matheo</div>
      </div>
      <div className="app-bottom-nav__items">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.id === active;

          return (
            <button
              key={tab.id}
              className={cn('app-bottom-nav__item', isActive && 'app-bottom-nav__item--active')}
              onClick={() => navigate(tab.path)}
              type="button"
            >
              <div className="app-bottom-nav__icon">
                <Icon size={19} strokeWidth={isActive ? 2.3 : 1.9} />
              </div>
              <div className="app-bottom-nav__copy">
                <span className="app-bottom-nav__label">{tab.label}</span>
              </div>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
