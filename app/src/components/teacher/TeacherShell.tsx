import { ReactNode, useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { BookOpen, ClipboardList, FileText, Home, LogOut, Megaphone, Menu, Users, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import '../../styles/teacher-dashboard.css';

export type TeacherSectionKey =
  | 'dashboard'
  | 'classes'
  | 'worksheets'
  | 'homework'
  | 'students'
  | 'announcements'
  | 'lesson-plans';

const navItems: Array<{
  id: TeacherSectionKey;
  label: string;
  icon: typeof Home;
  to: string;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: Home, to: '/app/teacher' },
  { id: 'classes', label: 'Classes', icon: Users, to: '/app/teacher/classes' },
  { id: 'worksheets', label: 'Worksheets', icon: BookOpen, to: '/app/teacher/worksheets' },
  { id: 'homework', label: 'Homework', icon: ClipboardList, to: '/app/teacher/homework' },
  { id: 'students', label: 'Students', icon: Users, to: '/app/teacher/students' },
  { id: 'announcements', label: 'Announcements', icon: Megaphone, to: '/app/teacher/announcements' },
  { id: 'lesson-plans', label: 'Lesson Plans', icon: FileText, to: '/app/teacher/lesson-plans' },
];

const sectionMeta: Record<TeacherSectionKey, { title: string; subtitle: string }> = {
  dashboard: { title: 'Teacher Command Center', subtitle: 'Class metrics, review queues, and next actions.' },
  classes: { title: 'Classes', subtitle: 'Manage classrooms, join codes, and class-by-class workload.' },
  worksheets: { title: 'Worksheets', subtitle: 'Organize source material and prepare the next homework set.' },
  homework: { title: 'Homework Tracker', subtitle: 'Track drafts, published work, and review queues.' },
  students: { title: 'Students', subtitle: 'Search rosters and jump into class-specific analytics.' },
  announcements: { title: 'Announcements', subtitle: 'Keep classroom communication visible and current.' },
  'lesson-plans': { title: 'Lesson Plans', subtitle: 'Use class signals to steer the next teaching block.' },
};

export default function TeacherShell({
  children,
  classId,
  section = 'dashboard',
}: {
  children: ReactNode;
  classId?: string;
  section?: TeacherSectionKey;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    document.documentElement.classList.add('teacher-theme');
    document.body.classList.add('teacher-theme');
    return () => {
      document.documentElement.classList.remove('teacher-theme');
      document.body.classList.remove('teacher-theme');
    };
  }, []);

  const activeMeta = sectionMeta[section];
  const userLabel = user?.name?.trim() || user?.email || 'Teacher';

  return (
    <div className="teacher-app">
      <div className="teacher-shell">
        <aside className={`teacher-sidebar ${mobileNavOpen ? 'is-open' : ''}`}>
          <button className="teacher-brand" onClick={() => {
            setMobileNavOpen(false);
            navigate('/app/teacher');
          }} type="button">
            <span className="teacher-brand-mark">V</span>
            <span className="teacher-brand-copy">
              <strong>Vedora</strong>
              <span>Teacher workspace</span>
            </span>
          </button>
          <nav className="teacher-nav">
            {navItems.map(({ id, label, icon: Icon, to }) => (
              <NavLink key={id} to={to} end={id === 'dashboard'} onClick={() => setMobileNavOpen(false)}>
                <Icon size={18} />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="teacher-sidebar-footer">
            {classId ? (
              <button className="teacher-sidebar-chip" onClick={() => {
                setMobileNavOpen(false);
                navigate(`/app/teacher/classes/${classId}`);
              }} type="button">
                Current class
              </button>
            ) : null}
            <button type="button" onClick={() => void logout()}>
              <LogOut size={18} />
              <span>Sign out</span>
            </button>
          </div>
        </aside>
        <div className={`teacher-sidebar-backdrop ${mobileNavOpen ? 'is-open' : ''}`} onClick={() => setMobileNavOpen(false)} aria-hidden="true" />
        <main className="teacher-main">
          <div className="teacher-topbar">
            <div className="teacher-topbar__leading">
              <button className="teacher-menu-button" onClick={() => setMobileNavOpen((value) => !value)} type="button" aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'}>
                {mobileNavOpen ? <X size={18} /> : <Menu size={18} />}
              </button>
              <div className="teacher-topbar__copy">
                <div className="teacher-topbar__eyebrow">{activeMeta.title}</div>
                <div className="teacher-muted">{activeMeta.subtitle}</div>
              </div>
            </div>
            <div className="teacher-user">
              <div className="teacher-user__copy">
                <strong>{userLabel}</strong>
                <span className="teacher-muted teacher-text-break">{user?.email}</span>
              </div>
              <span className="teacher-avatar">{userLabel.slice(0, 1).toUpperCase()}</span>
            </div>
          </div>
          <div className="teacher-content">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
