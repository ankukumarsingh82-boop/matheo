import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function StudentRoute({ children }: { children: JSX.Element }) {
  const { user } = useAuth();

  // Allow students and parents (and unloaded state — ProtectedRoute handles that)
  if (!user || user.role === 'STUDENT' || user.role === 'PARENT') {
    return children;
  }

  const isTeacher = user.role === 'TEACHER' || user.role === 'ADMIN';

  return (
    <div className="student-route-gate">
      <div className="student-route-gate__card">
        <div className="student-route-gate__eyebrow">Vedora Student Workspace</div>
        <h1>
          {isTeacher ? 'This page is for students only' : 'Access restricted'}
        </h1>
        <p>
          {isTeacher
            ? 'Teacher and admin accounts cannot access the student workspace.'
            : 'Only student accounts can view this page.'}
        </p>
        <p>Current role: <strong>{user.role}</strong></p>
        {isTeacher ? (
          <Link to="/app/teacher">Go to Teacher Dashboard</Link>
        ) : (
          <Link to="/login">Go to Login</Link>
        )}
      </div>
    </div>
  );
}
