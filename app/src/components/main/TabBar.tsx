import { useQuery } from '@tanstack/react-query';
import { BarChart3, BookOpen, Bot, Calculator, CircleHelp, Home, Library, Plus, Search, Settings, Users } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { vedoraLogoUrl } from '@/lib/brandAssets';
import { fetchMe } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { SubjectSwitcher } from './SubjectSwitcher';

type TabId = 'home' | 'classes' | 'learn' | 'solve' | 'corrector' | 'notes' | 'mocks';
type TabBarVariant = 'studio' | 'dashboard';
const GENERATED_ASSESSMENT_STORAGE_KEY = 'mathema.generated-assessment';

const baseTabs: Array<{
  id: TabId;
  label: string;
  hint: string;
  path: string;
  icon: typeof Home;
}> = [
  { id: 'home', label: 'Dashboard', hint: 'Plan', path: '/app', icon: Home },
  { id: 'learn', label: 'Curriculum', hint: 'Mastery', path: '/app/learn', icon: BookOpen },
  { id: 'solve', label: 'Solver', hint: 'Solve', path: '/app/solve', icon: Calculator },
  { id: 'corrector', label: 'Corrector', hint: 'Review', path: '/app/corrector', icon: Bot },
  { id: 'notes', label: 'Library', hint: 'Notes', path: '/app/notes', icon: Library },
  { id: 'mocks', label: 'Tests', hint: 'Exam prep', path: '/app/mocks', icon: BarChart3 },
];

const SUPPORT_EMAIL = 'support@edvera.app';

function hasStoredGeneratedAssessment() {
  if (typeof window === 'undefined') return false;

  try {
    const raw = sessionStorage.getItem(GENERATED_ASSESSMENT_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { assessment?: { questions?: unknown[] }; source?: unknown } | null;
    return !!parsed?.assessment && Array.isArray(parsed.assessment.questions) && typeof parsed.source === 'string';
  } catch {
    return false;
  }
}

export function TabBar({
  profileInitials = 'A',
  variant = 'studio',
}: {
  profileInitials?: string;
  variant?: TabBarVariant;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const tabs = me.data?.role === 'STUDENT'
    ? [
      baseTabs[0],
      { id: 'classes' as const, label: 'Classes', hint: 'Joined', path: '/app/classes', icon: Users },
      ...baseTabs.slice(1),
    ]
    : baseTabs;

  const navigateToTab = (tab: typeof tabs[number]) => {
    if (tab.id === 'mocks' && hasStoredGeneratedAssessment()) {
      navigate('/app/mocks/generated');
      return;
    }

    navigate(tab.path);
  };

  const active: TabId =
    location.pathname.startsWith('/app/classes') ? 'classes'
      : location.pathname.startsWith('/app/learn') ? 'learn'
      : location.pathname.startsWith('/app/solve') || location.pathname.startsWith('/app/helper') ? 'solve'
        : location.pathname.startsWith('/app/corrector') ? 'corrector'
          : location.pathname.startsWith('/app/notes') ? 'notes'
            : location.pathname.startsWith('/app/mocks') ? 'mocks'
              : 'home';
  const isSettingsRoute = location.pathname.startsWith('/app/me');

  if (variant === 'dashboard') {
    return (
      <>
        <header className="stitch-classic-topbar">
          <div className="stitch-classic-topbar__mobilebrand">
            <button
              aria-label="Open profile"
              className="stitch-classic-topbar__mobile-avatar"
              onClick={() => navigate('/app/me')}
              type="button"
            >
              <span>{profileInitials}</span>
            </button>
            <button className="stitch-classic-topbar__brand" onClick={() => navigate('/app')} type="button">
              <img alt="" aria-hidden="true" className="app-brand-logo" src={vedoraLogoUrl} />
              <span>Vedora</span>
            </button>
          </div>

          <div className="stitch-classic-topbar__left">
            <button className="stitch-classic-topbar__brand" onClick={() => navigate('/app')} type="button">
              <img alt="" aria-hidden="true" className="app-brand-logo" src={vedoraLogoUrl} />
              <span>Vedora</span>
            </button>
            <label className="stitch-classic-topbar__search" htmlFor="dashboard-search">
              <Search size={16} />
              <input
                id="dashboard-search"
                aria-label="Search topics or notes"
                placeholder="Search topics, notes..."
                type="text"
              />
            </label>
          </div>

          <div className="stitch-classic-topbar__actions">
            <button
              aria-label="Notifications"
              className="stitch-classic-topbar__icon"
              onClick={() => navigate('/app/report')}
              type="button"
            >
              <BellIcon />
            </button>
            <button
              aria-label="Help"
              className="stitch-classic-topbar__icon stitch-classic-topbar__icon--desktop"
              onClick={() => {
                window.location.href = `mailto:${SUPPORT_EMAIL}`;
              }}
              type="button"
            >
              <CircleHelp size={20} />
            </button>
            <button
              aria-label="Open profile"
              className="stitch-classic-topbar__avatar stitch-classic-topbar__icon--desktop"
              onClick={() => navigate('/app/me')}
              type="button"
            >
              <span>{profileInitials}</span>
            </button>
          </div>
        </header>

        <aside className="stitch-classic-rail" aria-label="Primary">
          <div className="stitch-classic-rail__items">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = tab.id === active && !isSettingsRoute;

              return (
                <button
                  key={tab.id}
                  className={cn('stitch-classic-rail__item', isActive && 'stitch-classic-rail__item--active')}
                  onClick={() => navigateToTab(tab)}
                  type="button"
                >
                  <span className="stitch-classic-rail__item-icon">
                    <Icon size={22} strokeWidth={isActive ? 2.15 : 1.85} />
                  </span>
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Subject switcher — student only */}
          {me.data?.role === 'STUDENT' && (
            <div className="stitch-classic-rail__switcher">
              <SubjectSwitcher />
            </div>
          )}

          <div className="stitch-classic-rail__cta-wrap">
            <Button className="stitch-classic-rail__cta" onClick={() => navigate('/app/solve')} variant="default">
              <Plus size={16} />
              New Problem
            </Button>
          </div>

          <div className="stitch-classic-rail__footer">
            <button
              className={cn('stitch-classic-rail__utility', isSettingsRoute && 'stitch-classic-rail__utility--active')}
              onClick={() => navigate('/app/me/settings')}
              type="button"
            >
              <Settings size={18} />
              <span>Settings</span>
            </button>
            <button
              className="stitch-classic-rail__utility"
              onClick={() => {
                window.location.href = `mailto:${SUPPORT_EMAIL}`;
              }}
              type="button"
            >
              <CircleHelp size={18} />
              <span>Support</span>
            </button>
          </div>
        </aside>

        <nav className="stitch-mobile-nav" aria-label="Primary">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = tab.id === active && !isSettingsRoute;

            return (
              <button
                key={tab.id}
                className={cn('stitch-mobile-nav__item', isActive && 'stitch-mobile-nav__item--active')}
                onClick={() => navigateToTab(tab)}
                type="button"
              >
                <div className="stitch-mobile-nav__icon">
                  <Icon size={16} strokeWidth={isActive ? 2.3 : 1.9} />
                </div>
                <div className="stitch-mobile-nav__copy">
                  <span className="stitch-mobile-nav__label">{tab.label}</span>
                </div>
              </button>
            );
          })}
        </nav>
      </>
    );
  }

  return (
    <>
      <aside className="stitch-rail" aria-label="Primary">
        <div className="stitch-rail__brand">
          <button
            aria-label="Vedora home"
            className="stitch-rail__brand-lockup"
            onClick={() => navigate('/app')}
            type="button"
          >
            <img alt="" aria-hidden="true" className="app-brand-logo app-brand-logo--rail" src="/vedora-logo.svg" />
            <div className="stitch-rail__wordmark">Vedora</div>
          </button>
        </div>

        <div className="stitch-rail__items">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = tab.id === active && !isSettingsRoute;

            return (
              <button
                key={tab.id}
                className={cn('stitch-rail__item', isActive && 'stitch-rail__item--active')}
                onClick={() => navigateToTab(tab)}
                type="button"
              >
                <span className="stitch-rail__item-icon">
                  <Icon size={21} strokeWidth={isActive ? 2.25 : 1.9} />
                </span>
                <span className="stitch-rail__item-copy">
                  <span className="stitch-rail__item-label">{tab.label}</span>
                  <span className="stitch-rail__item-hint">{tab.hint}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Subject switcher — student only */}
        {me.data?.role === 'STUDENT' && (
          <div className="stitch-rail__switcher">
            <SubjectSwitcher />
          </div>
        )}

        <div className="stitch-rail__footer">
          <button
            className={cn('stitch-rail__utility', isSettingsRoute && 'stitch-rail__utility--active')}
            onClick={() => navigate('/app/me/settings')}
            type="button"
          >
            <Settings size={16} />
            <span>Settings</span>
          </button>
          <button
            className="stitch-rail__utility"
            onClick={() => {
              window.location.href = `mailto:${SUPPORT_EMAIL}`;
            }}
            type="button"
          >
            <CircleHelp size={16} />
            <span>Support</span>
          </button>
        </div>
      </aside>

      <nav className="stitch-mobile-nav" aria-label="Primary">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.id === active && !isSettingsRoute;

          return (
            <button
              key={tab.id}
              className={cn('stitch-mobile-nav__item', isActive && 'stitch-mobile-nav__item--active')}
              onClick={() => navigateToTab(tab)}
              type="button"
            >
              <div className="stitch-mobile-nav__icon">
                <Icon size={16} strokeWidth={isActive ? 2.3 : 1.9} />
              </div>
              <div className="stitch-mobile-nav__copy">
                <span className="stitch-mobile-nav__label">{tab.label}</span>
              </div>
            </button>
          );
        })}
      </nav>
    </>
  );
}

function BellIcon() {
  return (
    <svg aria-hidden="true" fill="none" height="20" viewBox="0 0 24 24" width="20">
      <path
        d="M14.857 17.082c.041.332-.062.721-.271 1.014a3.056 3.056 0 0 1-5.173 0 1.402 1.402 0 0 1-.271-1.014M18 8.5a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}
