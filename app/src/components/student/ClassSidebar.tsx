import { BarChart3, Bot, ChevronLeft, CircleHelp, ClipboardList, Home, LineChart, Settings } from 'lucide-react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { cn } from '@/lib/utils';

const SUPPORT_EMAIL = 'support@edvera.app';

type ClassTabId = 'dashboard' | 'homework' | 'corrector' | 'tests' | 'results';

const classTabs: Array<{
  id: ClassTabId;
  label: string;
  segment: string;
  icon: typeof Home;
}> = [
  { id: 'dashboard', label: 'Dashboard', segment: '', icon: Home },
  { id: 'homework', label: 'Homework', segment: 'homework', icon: ClipboardList },
  { id: 'corrector', label: 'AI Corrector', segment: 'corrector', icon: Bot },
  { id: 'tests', label: 'Tests', segment: 'mocks', icon: BarChart3 },
  { id: 'results', label: 'Results', segment: 'results', icon: LineChart },
];

function resolveActiveTab(pathname: string, classId: string): ClassTabId {
  const base = `/app/classes/${classId}`;
  if (pathname.startsWith(`${base}/homework`)) return 'homework';
  if (pathname.startsWith(`${base}/corrector`)) return 'corrector';
  if (pathname.startsWith(`${base}/mocks`)) return 'tests';
  if (pathname.startsWith(`${base}/results`)) return 'results';
  if (pathname.startsWith(`${base}/solve`) || pathname.startsWith(`${base}/notes`)) return 'dashboard';
  if (pathname === base || pathname.startsWith(`${base}/`)) return 'dashboard';
  return 'dashboard';
}

export function ClassSidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { classId = '' } = useParams();
  const active = resolveActiveTab(location.pathname, classId);
  const isSettingsRoute = location.pathname.startsWith('/app/me');

  const navigateToTab = (tab: typeof classTabs[number]) => {
    const suffix = tab.segment ? `/${tab.segment}` : '';
    navigate(`/app/classes/${classId}${suffix}`);
  };

  return (
    <>
      <aside className="stitch-classic-rail student-class-rail" aria-label="Class navigation">
        <button
          className="student-class-rail__back"
          onClick={() => navigate('/app')}
          type="button"
        >
          <ChevronLeft size={18} />
          <span>Back to classes</span>
        </button>

        <div className="stitch-classic-rail__items">
          {classTabs.map((tab) => {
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

      <nav className="stitch-mobile-nav student-class-mobile-nav" aria-label="Class navigation">
        <button
          className="stitch-mobile-nav__item student-class-mobile-nav__back"
          onClick={() => navigate('/app')}
          type="button"
        >
          <div className="stitch-mobile-nav__icon">
            <ChevronLeft size={16} />
          </div>
          <div className="stitch-mobile-nav__copy">
            <span className="stitch-mobile-nav__label">Classes</span>
          </div>
        </button>

        {classTabs.map((tab) => {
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
