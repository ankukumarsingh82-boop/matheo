import { useAuth } from '../context/AuthContext';
import '../styles/principal.css';

export default function ImpersonationBanner() {
  const { user, exitImpersonation } = useAuth();
  if (!user?.impersonatedBy) return null;

  return (
    <div className="impersonation-banner" role="status">
      <span>
        You are viewing as <strong>{user.name}</strong> — principal oversight session
      </span>
      <button className="impersonation-banner__exit" onClick={() => void exitImpersonation()} type="button">
        Exit
      </button>
    </div>
  );
}
