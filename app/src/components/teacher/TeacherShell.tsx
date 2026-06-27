import { ReactNode, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookMarked,
  ClipboardList,
  GraduationCap,
  Home,
  LogOut,
  Menu,
  Megaphone,
  Moon,
  NotebookPen,
  Search,
  SunMedium,
  Users,
  X,
} from 'lucide-react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import '../../styles/teacher-dashboard.css';

const TEACHER_THEME_KEY = 'vedora.teacher.theme';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Workspace', icon: Home, to: '/app/teacher' },
  { id: 'classes', label: 'Classes', icon: Users, to: '/app/teacher/classes' },
  { id: 'worksheets', label: 'Worksheets', icon: NotebookPen, to: '/app/teacher/worksheets' },
  { id: 'homework', label: 'Homework', icon: ClipboardList, to: '/app/teacher/homework' },
  { id: 'students', label: 'Students', icon: GraduationCap, to: '/app/teacher/students' },
  { id: 'announcements', label: 'Announcements', icon: Megaphone, to: '/app/teacher/announcements' },
  { id: 'lesson-plans', label: 'Lesson Plans', icon: BookMarked, to: '/app/teacher/lesson-plans' },
];

function readTeacherTheme() {
  if (typeof window === 'undefined') return 'dark';
  const stored = window.localStorage.getItem(TEACHER_THEME_KEY);
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function TeacherShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [theme, setTheme] = useState<'light' | 'dark'>(() => readTeacherTheme());
  const [searchValue, setSearchValue] = useState(searchParams.get('q') ?? '');
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  useEffect(() => {
    setSearchValue(searchParams.get('q') ?? '');
  }, [searchParams]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(TEACHER_THEME_KEY, theme);
    }
  }, [theme]);

  const activeNavId = useMemo(() => {
    if (location.pathname.includes('/classes/')) return 'classes';
    if (location.pathname.includes('/join-class/')) return 'students';
    if (location.pathname.endsWith('/teacher/classes')) return 'classes';
    if (location.pathname.endsWith('/teacher/worksheets')) return 'worksheets';
    if (location.pathname.endsWith('/teacher/homework')) return 'homework';
    if (location.pathname.endsWith('/teacher/students')) return 'students';
    if (location.pathname.endsWith('/teacher/announcements')) return 'announcements';
    if (location.pathname.endsWith('/teacher/lesson-plans')) return 'lesson-plans';
    return 'dashboard';
  }, [location.pathname]);

  const submitSearch = () => {
    const params = new URLSearchParams(searchParams);
    if (searchValue.trim()) {
      params.set('q', searchValue.trim());
    } else {
      params.delete('q');
    }
    navigate(`${location.pathname}${params.toString() ? `?${params.toString()}` : ''}`);
    setIsMenuOpen(false);
  };

  const goTo = (to: string) => {
    navigate(to);
    setIsMenuOpen(false);
  };

  return (
    <div className="teacher-app" data-theme={theme}>
      <div className="teacher-shell">
        <div className={`teacher-scrim ${isMenuOpen ? 'is-visible' : ''}`} onClick={() => setIsMenuOpen(false)} aria-hidden />
        <aside className={`teacher-sidebar ${isMenuOpen ? 'is-open' : ''}`}>
          <button className="teacher-brand" onClick={() => goTo('/app/teacher')} type="button">
            <span className="teacher-brand-mark"><GraduationCap size={20} /></span>
            <span>
              <strong>Vedora</strong>
              <small>Teacher Workspace</small>
            </span>
          </button>
          <div className="teacher-sidebar-group">
            <div className="teacher-sidebar-label">Command center</div>
            <nav className="teacher-nav">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeNavId === item.id;
                return (
                  <button
                    key={item.id}
                    className={isActive ? 'active' : undefined}
                    onClick={() => goTo(item.to)}
                    type="button"
                  >
                    <Icon size={18} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
          <div className="teacher-sidebar-foot">
            <Link to="/app" className="teacher-nav-link">
              <Bell size={18} />
              <span>Back to app</span>
            </Link>
            <button type="button" onClick={() => void logout()}>
              <LogOut size={18} />
              <span>Sign out</span>
            </button>
          </div>
        </aside>
        <main className="teacher-main">
          <div className="teacher-topbar">
            <div className="teacher-topbar-left">
              <button className="teacher-icon-button teacher-mobile-only" onClick={() => setIsMenuOpen((value) => !value)} type="button">
                {isMenuOpen ? <X size={18} /> : <Menu size={18} />}
              </button>
              <button className="teacher-shell-title" onClick={() => goTo('/app/teacher')} type="button">
                <span>Vedora</span>
                <small>{location.pathname.includes('/classes/') ? 'Classroom' : 'Mission Control'}</small>
              </button>
            </div>
            <div className="teacher-topbar-right">
              <label className="teacher-search">
                <Search size={18} />
                <input
                  value={searchValue}
                  onChange={(event) => setSearchValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      submitSearch();
                    }
                  }}
                  placeholder="Search classes, students, or drafts"
                />
              </label>
              <button
                className="teacher-icon-button"
                type="button"
                onClick={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
              >
                {theme === 'dark' ? <SunMedium size={18} /> : <Moon size={18} />}
              </button>
              <div className="teacher-user">
                <div>
                  <strong>{user?.name ?? 'Teacher'}</strong>
                  <span>{user?.email}</span>
                </div>
                <span className="teacher-avatar">{(user?.name ?? 'T').slice(0, 1).toUpperCase()}</span>
              </div>
            </div>
          </div>
          <div className="teacher-content">{children}</div>
        </main>
      </div>
    </div>
  );
}
