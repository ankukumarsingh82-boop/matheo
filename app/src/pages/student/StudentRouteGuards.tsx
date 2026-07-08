import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate } from 'react-router-dom';
import { fetchMe } from '../../lib/queries';

export function StudentOnlyRedirect({ children }: { children: ReactNode }) {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  if (me.isLoading) return null;
  if (me.data?.role === 'STUDENT') return <Navigate to="/app" replace />;
  return <>{children}</>;
}

export function StudentAwareScreen({
  student,
  fallback,
}: {
  student: ReactNode;
  fallback: ReactNode;
}) {
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  if (me.isLoading) return <div className="student-class-page">Loading…</div>;
  if (me.data?.role === 'STUDENT') return <>{student}</>;
  return <>{fallback}</>;
}
