import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute';
import TeacherRoute from './components/TeacherRoute';
import PrincipalRoute from './components/PrincipalRoute';
import ImpersonationBanner from './components/ImpersonationBanner';
import { AuthLoadingScreen } from './components/auth/AuthLanding';
import LoginPage from './pages/LoginPage';
import OnboardingPage from './pages/OnboardingPage';
import { getHomePathForRole, useAuth } from './context/AuthContext';
import './styles/student-grading-report.css';
import './styles/principal.css';
import { ToastHost } from './components/Toast';
import { trackPageView } from './lib/analytics';

const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage'));

const MainAppPage = lazy(() => import('./pages/MainAppPage'));
const TeacherClassPickerPage = lazy(() => import('./pages/TeacherClassPickerPage'));
const TeacherClassHubPage = lazy(() => import('./pages/TeacherClassHubPage'));
const TeacherClassAnalyticsPage = lazy(() => import('./pages/TeacherClassAnalyticsPage'));
const TeacherClassPublishedAssignmentsPage = lazy(() => import('./pages/TeacherClassPublishedAssignmentsPage'));
const TeacherClassStudentsPage = lazy(() => import('./pages/TeacherClassStudentsPage'));
const TeacherClassWorksheetsPage = lazy(() => import('./pages/TeacherClassWorksheetsPage'));
const TeacherAssignmentGradingPage = lazy(() => import('./pages/TeacherAssignmentGradingPage'));
const TeacherGradeAssistPage = lazy(() => import('./pages/TeacherGradeAssistPage'));
const TeacherAssignmentPerformancePage = lazy(() => import('./pages/TeacherAssignmentPerformancePage'));
const TeacherStudentAnalyticsPage = lazy(() => import('./pages/TeacherStudentAnalyticsPage'));
const TeacherSettingsPage = lazy(() => import('./pages/TeacherSettingsPage'));
const WorksheetPrintPage = lazy(() => import('./pages/WorksheetPrintPage'));
const JoinClassPage = lazy(() => import('./pages/JoinClassPage'));
const PrincipalDashboardPage = lazy(() => import('./pages/PrincipalDashboardPage'));
const PrincipalTeachersPage = lazy(() => import('./pages/PrincipalTeachersPage'));
const PrincipalTeacherActivityPage = lazy(() => import('./pages/PrincipalTeacherActivityPage'));
const PrincipalClassesPage = lazy(() => import('./pages/PrincipalClassesPage'));
const PrincipalStudentsPage = lazy(() => import('./pages/PrincipalStudentsPage'));
const PrincipalAssignmentStatsPage = lazy(() => import('./pages/PrincipalAssignmentStatsPage'));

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
  const { user } = useAuth();
  return (
    <div className={user?.impersonatedBy ? 'app-with-impersonation-banner' : undefined}>
      <PageViewTracker />
      <ImpersonationBanner />
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route path="/register" element={<Navigate to="/onboarding" replace />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/verify-email" element={<Navigate to="/onboarding" replace />} />

          <Route
            path="/app/teacher"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherClassPickerPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/settings"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherSettingsPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes/:classId/grade-assist"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherGradeAssistPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes/:classId"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherClassHubPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes/:classId/analytics"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherClassAnalyticsPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes/:classId/published-assignments"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherClassPublishedAssignmentsPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes/:classId/students"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherClassStudentsPage />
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
            path="/app/teacher/classes/:classId/worksheets"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherClassWorksheetsPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes/:classId/worksheets/:worksheetId/print"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <WorksheetPrintPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes/:classId/assignments/:assignmentId/grading"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherAssignmentGradingPage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/teacher/classes/:classId/assignments/:assignmentId/performance"
            element={
              <ProtectedRoute>
                <TeacherRoute>
                  <TeacherAssignmentPerformancePage />
                </TeacherRoute>
              </ProtectedRoute>
            }
          />

          <Route path="/app/teacher/classes" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/app/teacher/worksheets" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/app/teacher/homework" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/app/teacher/students" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/app/teacher/announcements" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/app/teacher/lesson-plans" element={<Navigate to="/app/teacher" replace />} />
          <Route
            path="/app/teacher/worksheets/:classId/:worksheetId/print"
            element={<LegacyWorksheetPrintRedirect />}
          />

          <Route
            path="/app/principal"
            element={
              <ProtectedRoute>
                <PrincipalRoute>
                  <PrincipalDashboardPage />
                </PrincipalRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/principal/teachers"
            element={
              <ProtectedRoute>
                <PrincipalRoute>
                  <PrincipalTeachersPage />
                </PrincipalRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/principal/teachers/:teacherId"
            element={
              <ProtectedRoute>
                <PrincipalRoute>
                  <PrincipalTeacherActivityPage />
                </PrincipalRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/principal/classes"
            element={
              <ProtectedRoute>
                <PrincipalRoute>
                  <PrincipalClassesPage />
                </PrincipalRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/principal/students"
            element={
              <ProtectedRoute>
                <PrincipalRoute>
                  <PrincipalStudentsPage />
                </PrincipalRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/principal/assignments/:assignmentId"
            element={
              <ProtectedRoute>
                <PrincipalRoute>
                  <PrincipalAssignmentStatsPage />
                </PrincipalRoute>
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

          <Route path="/teacher" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/teacher/classes" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/teacher/worksheets" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/teacher/homework" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/teacher/students" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/teacher/announcements" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/teacher/lesson-plans" element={<Navigate to="/app/teacher" replace />} />
          <Route path="/teacher/classes/:classId" element={<LegacyTeacherClassRedirect />} />
          <Route path="/teacher/classes/:classId/students/:studentId" element={<LegacyTeacherStudentRedirect />} />
          <Route path="/join-class/:joinCode" element={<LegacyJoinClassRedirect />} />

          <Route path="/" element={<RootRedirect />} />
          <Route path="/student" element={<Navigate to="/app" replace />} />
          <Route path="/parent" element={<Navigate to="/app" replace />} />
          <Route path="/learn" element={<Navigate to="/app" replace />} />
          <Route path="/learn/:code" element={<Navigate to="/app" replace />} />
          <Route path="/settings" element={<Navigate to="/app/me/settings" replace />} />
          <Route path="/app-legacy" element={<Navigate to="/app" replace />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </Suspense>
      <ToastHost />
    </div>
  );
}

function RootRedirect() {
  const { user, ready } = useAuth();
  if (!ready) return <AuthLoadingScreen />;
  if (user) return <Navigate to={getHomePathForRole(user.role)} replace />;
  return <Navigate to="/login" replace />;
}

function LegacyTeacherClassRedirect() {
  const { classId = '' } = useParams();
  return <Navigate to={`/app/teacher/classes/${classId}`} replace />;
}

function LegacyTeacherStudentRedirect() {
  const { classId = '', studentId = '' } = useParams();
  return <Navigate to={`/app/teacher/classes/${classId}/students/${studentId}`} replace />;
}

function LegacyJoinClassRedirect() {
  const { joinCode = '' } = useParams();
  return <Navigate to={`/app/join-class/${joinCode}`} replace />;
}

function LegacyWorksheetPrintRedirect() {
  const { classId = '', worksheetId = '' } = useParams();
  return <Navigate to={`/app/teacher/classes/${classId}/worksheets/${worksheetId}/print`} replace />;
}
