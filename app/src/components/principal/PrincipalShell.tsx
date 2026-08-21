import { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import '../../styles/teacher-dashboard.css';
import '../../styles/principal.css';

export default function PrincipalShell({
  children,
  title = 'School console',
}: {
  children: ReactNode;
  title?: string;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const userLabel = user?.name?.trim() || user?.email || 'Principal';

  return (
    <div className={`teacher-app teacher-app--standalone${user?.impersonatedBy ? ' app-with-impersonation-banner' : ''}`}>
      <header className="teacher-minimal-header">
        <div className="teacher-minimal-header__leading">
          <button
            className="teacher-minimal-header__brand"
            onClick={() => navigate('/app/principal')}
            type="button"
          >
            <span className="teacher-brand-mark">V</span>
            <span className="teacher-brand-copy">
              <strong>Vedora</strong>
              <span>School</span>
            </span>
          </button>
        </div>
        <div className="teacher-minimal-header__title">{title}</div>
        <div className="teacher-minimal-header__actions">
          <div className="teacher-user teacher-user--compact">
            <div className="teacher-user__copy">
              <strong>{userLabel}</strong>
            </div>
            <span className="teacher-avatar">{userLabel.slice(0, 1).toUpperCase()}</span>
          </div>
          <button className="teacher-minimal-header__icon-button" onClick={() => void logout()} type="button" aria-label="Sign out">
            <LogOut size={18} />
          </button>
        </div>
      </header>
      <nav className="principal-nav" aria-label="School console">
        <NavLink className={({ isActive }) => `principal-nav__link${isActive ? ' is-active' : ''}`} end to="/app/principal">
          Overview
        </NavLink>
        <NavLink className={({ isActive }) => `principal-nav__link${isActive ? ' is-active' : ''}`} to="/app/principal/teachers">
          Teachers
        </NavLink>
        <NavLink className={({ isActive }) => `principal-nav__link${isActive ? ' is-active' : ''}`} to="/app/principal/classes">
          Classes
        </NavLink>
        <NavLink className={({ isActive }) => `principal-nav__link${isActive ? ' is-active' : ''}`} to="/app/principal/students">
          Students
        </NavLink>
      </nav>
      <main className="teacher-minimal-main">
        <div className="teacher-content teacher-content--centered">
          {children}
        </div>
      </main>
    </div>
  );
}

export function PrincipalCopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  return (
    <button
      className="teacher-button teacher-button--ghost"
      onClick={() => void navigator.clipboard.writeText(value)}
      type="button"
    >
      {label}
    </button>
  );
}