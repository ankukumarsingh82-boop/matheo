import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminDraftEditorScreen } from '../components/admin/AdminDraftEditorScreen';
import { AdminDraftListScreen } from '../components/admin/AdminDraftListScreen';
import { AdminIngestScreen } from '../components/admin/AdminIngestScreen';
import TeacherRoute from '../components/TeacherRoute';
import { ConceptLessonScreen } from '../components/main/ConceptLessonScreen';
import { CustomQuestionPaperScreen } from '../components/main/CustomQuestionPaperScreen';
import { GeneratedAssessmentScreen } from '../components/main/GeneratedAssessmentScreen';
import { HomeScreen } from '../components/main/HomeScreen';
import { LearnScreen } from '../components/main/LearnScreen';
import { MathHelperScreen } from '../components/main/MathHelperScreen';
import { MeScreen } from '../components/main/MeScreen';
import { MockExamPlayScreen } from '../components/main/MockExamPlayScreen';
import { MockResultDetailScreen } from '../components/main/MockResultDetailScreen';
import { MocksScreen } from '../components/main/MocksScreen';
import { NotesListScreen } from '../components/main/NotesListScreen';
import { ReportScreen } from '../components/main/ReportScreen';
import { SettingsScreen } from '../components/main/SettingsScreen';
import { UploadProblemScreen } from '../components/main/UploadProblemModal';
import JoinClassPage from './JoinClassPage';
import TeacherClassPage from './TeacherClassPage';
import TeacherDashboardPage from './TeacherDashboardPage';
import TeacherStudentAnalyticsPage from './TeacherStudentAnalyticsPage';
import '../styles/onboarding.css';
import '../styles/main-app.css';
import '../styles/main-app-polish.css';
import '../styles/main-app-adaptive.css';
import '../styles/main-app-stitch.css';

export default function MainAppPage() {
  return (
    <div className="edvera-main-app mathema-app">
      <div className="mathema-viewport">
        <div className="mathema-workspace">
          <div className="mathema-stage">
            <Routes>
              <Route index element={<HomeScreen />} />
              <Route path="learn" element={<LearnScreen />} />
              <Route path="learn/:code" element={<ConceptLessonScreen />} />
              <Route path="notes" element={<NotesListScreen />} />
              <Route path="corrector" element={<UploadProblemScreen />} />
              <Route path="mocks" element={<MocksScreen />} />
              <Route path="mocks/generated" element={<GeneratedAssessmentScreen />} />
              <Route path="mocks/custom-paper" element={<CustomQuestionPaperScreen />} />
              <Route path="solve" element={<MathHelperScreen />} />
              <Route path="helper" element={<MathHelperScreen />} />
              <Route path="mocks/play/:resultId" element={<MockExamPlayScreen />} />
              <Route path="mocks/result/:resultId" element={<MockResultDetailScreen />} />
              <Route path="me" element={<MeScreen />} />
              <Route path="me/settings" element={<SettingsScreen />} />
              <Route path="report" element={<ReportScreen />} />
              <Route path="admin/ingest" element={<AdminIngestScreen />} />
              <Route path="admin/drafts" element={<AdminDraftListScreen />} />
              <Route path="admin/drafts/:id" element={<AdminDraftEditorScreen />} />
              <Route
                path="teacher"
                element={(
                  <TeacherRoute>
                    <TeacherDashboardPage />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/classes"
                element={(
                  <TeacherRoute>
                    <TeacherDashboardPage />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/worksheets"
                element={(
                  <TeacherRoute>
                    <TeacherDashboardPage />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/homework"
                element={(
                  <TeacherRoute>
                    <TeacherDashboardPage />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/students"
                element={(
                  <TeacherRoute>
                    <TeacherDashboardPage />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/announcements"
                element={(
                  <TeacherRoute>
                    <TeacherDashboardPage />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/lesson-plans"
                element={(
                  <TeacherRoute>
                    <TeacherDashboardPage />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/classes/:classId"
                element={(
                  <TeacherRoute>
                    <TeacherClassPage />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/classes/:classId/students/:studentId"
                element={(
                  <TeacherRoute>
                    <TeacherStudentAnalyticsPage />
                  </TeacherRoute>
                )}
              />
              <Route path="join-class/:joinCode" element={<JoinClassPage />} />
              <Route path="*" element={<Navigate to="." replace />} />
            </Routes>
          </div>
        </div>
      </div>
    </div>
  );
}
