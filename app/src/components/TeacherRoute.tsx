import type { JSX } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import '../styles/teacher-dashboard.css';

export default function TeacherRoute({ children }: { children: JSX.Element }) {
  const { user } = useAuth();

  if (user?.role === 'TEACHER' || user?.role === 'ADMIN') {
    return children;
  }

  const isStudent = user?.role === 'STUDENT';

  return (
    <div className="teacher-app" data-theme="dark">
      <div className="teacher-content" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px' }}>
        <div className="teacher-panel teacher-stack" style={{ maxWidth: 560, width: '100%' }}>
          <div className="teacher-eyebrow">Vedora access</div>
          <h1 style={{ margin: 0, fontSize: 28 }}>
          {isStudent ? 'Sorry, you are logged in as a Student' : 'This account is not a teacher account'}
          </h1>
          <p className="teacher-muted">
            Teacher workspace access is available only to teacher and admin accounts.
          </p>
          <p className="teacher-muted">
            Current role: <strong style={{ color: 'var(--teacher-text-strong)' }}>{user?.role ?? 'UNKNOWN'}</strong>
          </p>
          <Link to="/app" className="teacher-button">
            Go to Vedora
          </Link>
        </div>
      </div>
    </div>
  );
}
