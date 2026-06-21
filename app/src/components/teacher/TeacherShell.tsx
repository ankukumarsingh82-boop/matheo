import { NavLink, useNavigate } from 'react-router-dom';
import { BarChart3, BookOpen, GraduationCap, Home, LogOut, Search, Settings, Users } from 'lucide-react';
import { ReactNode } from 'react';
import { useAuth } from '../../context/AuthContext';
import '../../styles/teacher-dashboard.css';

export default function TeacherShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="teacher-app">
      <div className="teacher-shell">
        <aside className="teacher-sidebar">
          <button className="teacher-brand" onClick={() => navigate('/teacher')} type="button">
            <span className="teacher-brand-mark"><GraduationCap size={19} /></span>
            <span>Matheo Teacher</span>
          </button>
          <nav className="teacher-nav">
            <NavLink to="/teacher" end><Home size={18} />Dashboard</NavLink>
            <NavLink to="/teacher"><Users size={18} />Classes</NavLink>
            <NavLink to="/teacher"><BookOpen size={18} />Knowledge</NavLink>
            <NavLink to="/teacher"><BarChart3 size={18} />Analytics</NavLink>
            <NavLink to="/teacher"><Settings size={18} />Settings</NavLink>
          </nav>
          <nav className="teacher-nav" style={{ marginTop: 'auto' }}>
            <button type="button" onClick={() => void logout()}><LogOut size={18} />Sign out</button>
          </nav>
        </aside>
        <main className="teacher-main">
          <div className="teacher-topbar">
            <label className="teacher-search">
              <Search size={18} />
              <input placeholder="Search classes, students, concepts" />
            </label>
            <div className="teacher-user">
              <span>{user?.email}</span>
              <span className="teacher-avatar">{(user?.name ?? 'T').slice(0, 1).toUpperCase()}</span>
            </div>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
