import { Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { fetchMe } from '../../lib/queries';

/** Gates admin review routes to ADMIN_EMAILS allowlist (via Me.adminConsoleAccess). */
export function AdminConsoleGate({ children }: { children: React.ReactNode }) {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });

  if (me.isLoading) {
    return <div style={{ padding: 24 }}>Checking admin access…</div>;
  }
  if (!me.data?.adminConsoleAccess) {
    if (me.data?.role === 'ADMIN') {
      return (
        <div style={{ padding: 24, maxWidth: 480 }}>
          <h1 style={{ fontSize: 20, marginBottom: 8 }}>Admin console access denied</h1>
          <p>
            This account has the ADMIN role but is not on the ADMIN_EMAILS allowlist.
            Add the email to ADMIN_EMAILS and restart the API, then try again.
          </p>
        </div>
      );
    }
    return <Navigate to="/app/me" replace />;
  }
  return <>{children}</>;
}
