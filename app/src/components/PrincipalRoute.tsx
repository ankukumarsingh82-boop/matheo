import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import '../styles/teacher-dashboard.css';

export default function PrincipalRoute({ children }: { children: JSX.Element }) {
  const { user } = useAuth();

  if (user?.role === 'PRINCIPAL') {
    return children;
  }

  return (
    <div className="teacher-role-gate">
      <div className="teacher-role-gate__card">
        <div className="teacher-role-gate__eyebrow">School console</div>
        <h1>This account is not a school administrator</h1>
        <p>Only a principal / academic manager account can open this workspace.</p>
        <p>
          Current role: <strong>{user?.role ?? 'UNKNOWN'}</strong>
        </p>
        <Link to="/app">Go to Vedora</Link>
      </div>
    </div>
  );
}
