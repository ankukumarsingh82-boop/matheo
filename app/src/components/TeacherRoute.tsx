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
    <div className="teacher-role-gate">
      <div className="teacher-role-gate__card">
        <div className="teacher-role-gate__eyebrow">Vedora Teacher Workspace</div>
        <h1>{isStudent ? 'Sorry, you are logged in as a Student' : 'This account is not a teacher account'}</h1>
        <p>
          {isStudent
            ? 'Switch to a teacher or admin account to open the teacher workspace.'
            : 'Only teacher and admin accounts can use the teacher workspace.'}
        </p>
        <p>
          Current role: <strong>{user?.role ?? 'UNKNOWN'}</strong>
        </p>
        <Link to="/app">Go to Vedora</Link>
      </div>
    </div>
  );
}
