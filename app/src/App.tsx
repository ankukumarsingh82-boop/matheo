import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import { ToastHost } from './components/Toast';
import { trackPageView } from './lib/analytics';

/**
 * Vedora — Sage 통합 앱 라우팅 (인도 PoC).
 *   /          → /app  (인증 후 단일 앱 진입점)
 *   /onboarding → fast signup flow → /app
 *   /login      → sage 로그인
 *   /app/*      → MainAppPage (5탭 + lesson + settings)
 *
 *   옛 web UI 는 제거됨. 앱은 단일 /app 진입점만 유지한다.
 *
 *   /settings, /learn/:code 는 sage 화면으로 redirect 처리 (외부 링크 호환).
 */

// 인증 진입점
const LoginPage = lazy(() => import('./pages/LoginPage'));
const OnboardingPage = lazy(() => import('./pages/OnboardingPage'));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));

// 메인 sage 앱
const MainAppPage = lazy(() => import('./pages/MainAppPage'));

function PageViewTracker() {
  const location = useLocation();
  useEffect(() => {
    trackPageView(location.pathname + location.search);
  }, [location.pathname, location.search]);
  return null;
}

function PageFallback() {
  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      backgroundColor: 'var(--p-bg, #f5f7f3)', color: 'var(--p-muted, #5C6B85)',
      fontFamily: '"Source Serif 4", Georgia, serif', fontSize: 14,
    }}>—</div>
  );
}

export default function App() {
  return (
    <>
      <PageViewTracker />
      <Suspense fallback={<PageFallback />}>
        <Routes>
          {/* Auth flow */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/register" element={<Navigate to="/onboarding" replace />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<Navigate to="/onboarding" replace />} />

          {/* Main sage app — all post-auth UX */}
          <Route
            path="/app/*"
            element={
              <ProtectedRoute>
                <MainAppPage />
              </ProtectedRoute>
            }
          />

          {/* Root + legacy paths → consolidate to /app */}
          <Route path="/" element={<Navigate to="/app" replace />} />
          <Route path="/student" element={<Navigate to="/app" replace />} />
          <Route path="/parent" element={<Navigate to="/app" replace />} />
          <Route path="/teacher" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/teacher/classes" element={<Navigate to="/app/teacher/classes" replace />} />
          <Route path="/teacher/worksheets" element={<Navigate to="/app/teacher/worksheets" replace />} />
          <Route path="/teacher/homework" element={<Navigate to="/app/teacher/homework" replace />} />
          <Route path="/teacher/students" element={<Navigate to="/app/teacher/students" replace />} />
          <Route path="/teacher/announcements" element={<Navigate to="/app/teacher/announcements" replace />} />
          <Route path="/teacher/lesson-plans" element={<Navigate to="/app/teacher/lesson-plans" replace />} />
          <Route path="/teacher/classes/:classId" element={<TeacherClassRedirect />} />
          <Route path="/teacher/classes/:classId/students/:studentId" element={<TeacherStudentRedirect />} />
          <Route path="/join-class/:joinCode" element={<JoinClassRedirect />} />
          <Route path="/learn" element={<Navigate to="/app/learn" replace />} />
          <Route path="/learn/:code" element={<LegacyLessonRedirect />} />
          <Route path="/settings" element={<Navigate to="/app/me/settings" replace />} />
          <Route path="/app-legacy" element={<Navigate to="/app" replace />} />

          {/* Unknown paths → /app (or /login via ProtectedRoute if unauth) */}
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </Suspense>
      <ToastHost />
    </>
  );
}

// /learn/:code → /app/learn/:code
function LegacyLessonRedirect() {
  const code = useLocation().pathname.split('/').pop() || '';
  return <Navigate to={`/app/learn/${code}`} replace />;
}

function TeacherClassRedirect() {
  const parts = useLocation().pathname.split('/');
  const classId = parts[3] ?? '';
  return <Navigate to={`/app/teacher/classes/${classId}`} replace />;
}

function TeacherStudentRedirect() {
  const parts = useLocation().pathname.split('/');
  const classId = parts[3] ?? '';
  const studentId = parts[5] ?? '';
  return <Navigate to={`/app/teacher/classes/${classId}/students/${studentId}`} replace />;
}

function JoinClassRedirect() {
  const joinCode = useLocation().pathname.split('/').pop() || '';
  return <Navigate to={`/app/join-class/${joinCode}`} replace />;
}
