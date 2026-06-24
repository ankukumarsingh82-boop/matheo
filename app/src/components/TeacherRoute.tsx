import type { JSX } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function TeacherRoute({ children }: { children: JSX.Element }) {
  const { user } = useAuth();

  if (user?.role === 'TEACHER' || user?.role === 'ADMIN') {
    return children;
  }

  const isStudent = user?.role === 'STUDENT';

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'linear-gradient(180deg, #f4f8ff 0%, #eef4ff 100%)',
      color: '#10233f',
      padding: '24px',
      fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
    }}>
      <div style={{
        maxWidth: 560,
        width: '100%',
        borderRadius: 24,
        border: '1px solid rgba(111, 147, 194, 0.22)',
        background: 'rgba(255, 255, 255, 0.9)',
        boxShadow: '0 20px 60px rgba(35, 74, 130, 0.12)',
        padding: 28,
      }}>
        <h1 style={{ margin: 0, fontSize: 28 }}>
          {isStudent ? 'Sorry, you are logged in as a Student' : 'This account is not a teacher account'}
        </h1>
        <p style={{ color: '#5f7491', margin: '12px 0 8px' }}>
          Teacher workspace access is available only to teacher and admin accounts.
        </p>
        <p style={{ color: '#5f7491', marginBottom: 24 }}>
          Current role: <strong style={{ color: '#10233f' }}>{user?.role ?? 'UNKNOWN'}</strong>
        </p>
        <Link
          to="/app"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            textDecoration: 'none',
            background: '#155dfc',
            color: '#fff',
            borderRadius: 14,
            padding: '10px 14px',
            fontWeight: 800,
          }}
        >
          Go to Vedora
        </Link>
      </div>
    </div>
  );
}
