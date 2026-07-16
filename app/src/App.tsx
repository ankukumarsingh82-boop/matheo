import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import Lenis from 'lenis';

import ProtectedRoute from './components/ProtectedRoute';
import TeacherRoute from './components/TeacherRoute';
import { ToastHost } from './components/Toast';
import { trackPageView } from './lib/analytics';
import './styles/main-app-clean-ui.css';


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
const LandingPage = lazy(() => import('./pages/LandingPage'));

// 메인 sage 앱
const MainAppPage = lazy(() => import('./pages/MainAppPage'));
const TeacherDashboardPage = lazy(() => import('./pages/TeacherDashboardPage'));
const TeacherClassPage = lazy(() => import('./pages/TeacherClassPage'));
const TeacherStudentAnalyticsPage = lazy(() => import('./pages/TeacherStudentAnalyticsPage'));
const TeacherWorkspaceSectionPage = lazy(() => import('./pages/TeacherWorkspaceSectionPage'));
const JoinClassPage = lazy(() => import('./pages/JoinClassPage'));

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
  const location = useLocation();

  useEffect(() => {
    let lenis: Lenis | null = null;
    let rafId: number;

    const setupLenis = () => {
      // Find Radix ScrollArea viewport
      const scrollContainer = document.querySelector('[data-radix-scroll-area-viewport]');

      if (scrollContainer) {
        lenis = new Lenis({
          wrapper: scrollContainer,
          content: (scrollContainer.firstElementChild as HTMLElement) || scrollContainer,
          duration: 1.0,
          easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), // Apple-like easeOutExpo
          infinite: false,
          smoothWheel: true,
        });
      } else {
        // Fallback to default document/window scrolling (e.g. Teacher workspace)
        lenis = new Lenis({
          duration: 1.0,
          easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), // Apple-like easeOutExpo
          infinite: false,
          smoothWheel: true,
        });
      }

      const raf = (time: number) => {
        lenis?.raf(time);
        rafId = requestAnimationFrame(raf);
      };
      rafId = requestAnimationFrame(raf);
    };

    // Wait a tick for DOM tree and route layouts to render completely
    const timer = setTimeout(setupLenis, 250);

    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(rafId);
      if (lenis) {
        lenis.destroy();
      }
    };
  }, [location.pathname]); // Re-initialize or check on route changes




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
            path="/app/teacher"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherDashboardPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherWorkspaceSectionPage section="classes" />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/worksheets"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherWorkspaceSectionPage section="worksheets" />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/homework"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherWorkspaceSectionPage section="homework" />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/students"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherWorkspaceSectionPage section="students" />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/announcements"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherWorkspaceSectionPage section="announcements" />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/lesson-plans"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherWorkspaceSectionPage section="lesson-plans" />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes/:classId"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherClassPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes/:classId/students/:studentId"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherStudentAnalyticsPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/join-class/:joinCode"
            element={
              <ProtectedRoute>
                <JoinClassPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/*"
            element={
              <ProtectedRoute>
                <MainAppPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/teacher"
            element={<Navigate to="/app/teacher" replace />}
          />
          <Route
            path="/teacher/classes"
            element={<Navigate to="/app/teacher/classes" replace />}
          />
          <Route
            path="/teacher/worksheets"
            element={<Navigate to="/app/teacher/worksheets" replace />}
          />
          <Route
            path="/teacher/homework"
            element={<Navigate to="/app/teacher/homework" replace />}
          />
          <Route
            path="/teacher/students"
            element={<Navigate to="/app/teacher/students" replace />}
          />
          <Route
            path="/teacher/announcements"
            element={<Navigate to="/app/teacher/announcements" replace />}
          />
          <Route
            path="/teacher/lesson-plans"
            element={<Navigate to="/app/teacher/lesson-plans" replace />}
          />
          <Route
            path="/teacher/classes/:classId"
            element={<LegacyTeacherClassRedirect />}
          />
          <Route
            path="/teacher/classes/:classId/students/:studentId"
            element={<LegacyTeacherStudentRedirect />}
          />
          <Route
            path="/join-class/:joinCode"
            element={<LegacyJoinClassRedirect />}
          />

          {/* Public landing + legacy paths */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/student" element={<Navigate to="/app" replace />} />
          <Route path="/parent" element={<Navigate to="/app" replace />} />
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

function LegacyTeacherClassRedirect() {
  const { classId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const tab = searchParams.get('tab');
  return <Navigate to={`/app/teacher/classes/${classId}${tab ? `?tab=${tab}` : ''}`} replace />;
}

function LegacyTeacherStudentRedirect() {
  const { classId = '', studentId = '' } = useParams();
  return <Navigate to={`/app/teacher/classes/${classId}/students/${studentId}`} replace />;
}

function LegacyJoinClassRedirect() {
  const { joinCode = '' } = useParams();
  return <Navigate to={`/app/join-class/${joinCode}`} replace />;
}
