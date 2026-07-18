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
    return <Navigate to="/app/me" replace />;
  }
  return <>{children}</>;
}
