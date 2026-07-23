import { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, LogOut, Settings } from 'lucide-react';
import { SupportMenu } from '../support/SupportMenu';
import { useAuth } from '../../context/AuthContext';
import '../../styles/teacher-dashboard.css';

export default function TeacherShell({
  children,
  title = 'Mathematics',
  backTo,
  backLabel = 'All classes',
  showSettings = true,
}: {
  children: ReactNode;
  title?: string;
  backTo?: string;
  backLabel?: string;
  showSettings?: boolean;
}) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const userLabel = user?.name?.trim() || user?.email || 'Teacher';

  return (
    <div className="teacher-app teacher-app--standalone">
      <header className="teacher-minimal-header">
        <div className="teacher-minimal-header__leading">
          {backTo ? (
            <Link className="teacher-minimal-header__back" to={backTo}>
              <ArrowLeft size={16} />
              <span>{backLabel}</span>
            </Link>
          ) : (
            <button
              className="teacher-minimal-header__brand"
              onClick={() => navigate('/app/teacher')}
              type="button"
            >
              <span className="teacher-brand-mark">V</span>
              <span className="teacher-brand-copy">
                <strong>Vedora</strong>
                <span>Teacher</span>
              </span>
            </button>
          )}
        </div>
        <div className="teacher-minimal-header__title">{title}</div>
        <div className="teacher-minimal-header__actions">
          <SupportMenu
            iconSize={18}
            triggerClassName="teacher-minimal-header__icon-button"
          />
          {showSettings ? (
            <Link className="teacher-minimal-header__icon-button" to="/app/teacher/settings" aria-label="Settings">
              <Settings size={18} />
            </Link>
          ) : null}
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
      <main className="teacher-minimal-main">
        <div className="teacher-content teacher-content--centered">
          {children}
        </div>
      </main>
    </div>
  );
}
