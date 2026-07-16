import { useQuery } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { get } from '../lib/api';
import { useT } from '../lib/i18n';

type OnboardingSession = {
  currentStep: string;
  completedAt: string | null;
};

export default function ProtectedRoute({ children }: { children: JSX.Element }) {
  const { user, ready } = useAuth();
  const { t } = useT();
  const location = useLocation();
  const session = useQuery({
    queryKey: ['onboarding-session-guard'],
    queryFn: () => get<OnboardingSession | null>('/onboarding/session'),
    enabled: !!user,
  });

  if (!ready) return <FullPageMessage text={t('common.loading')} />;
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  if (session.isLoading) return <FullPageMessage text={t('common.loading')} />;
  if (session.data && !session.data.completedAt && session.data.currentStep !== 'done') {
    return <Navigate to="/onboarding?resume=1" replace />;
  }
  // Teachers who land on student routes get redirected to the teacher workspace
  const isTeacherRole = user.role === 'TEACHER' || user.role === 'ADMIN';
  const isStudentRoute = !location.pathname.startsWith('/app/teacher');
  if (isTeacherRole && isStudentRoute) {
    return <Navigate to="/app/teacher" replace />;
  }
  return children;

}

function FullPageMessage({ text }: { text: string }) {
  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center',
      justifyContent: 'center', color: '#5C6B85', backgroundColor: '#EFEBDF',
      fontFamily: '"Pretendard", -apple-system, sans-serif',
    }}>{text}</div>
  );
}
