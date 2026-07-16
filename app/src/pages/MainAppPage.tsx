import type { ReactNode } from 'react';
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
import { SubjectAvailabilityGate } from '../components/main/SubjectAvailabilityGate';
import JoinClassPage from './JoinClassPage';
import StudentClassesPage from './StudentClassesPage';
import SubjectDashboardPage from './SubjectDashboardPage';
import TeacherClassPage from './TeacherClassPage';
import TeacherDashboardPage from './TeacherDashboardPage';
import TeacherSettingsPage from './TeacherSettingsPage';
import TeacherStudentAnalyticsPage from './TeacherStudentAnalyticsPage';
import TeacherWorkspaceSectionPage from './TeacherWorkspaceSectionPage';
import '../styles/onboarding.css';
import '../styles/main-app.css';
import '../styles/main-app-polish.css';
import '../styles/main-app-adaptive.css';
import '../styles/main-app-stitch.css';
import '../styles/main-app-clean-ui.css';



export default function MainAppPage() {
  const subjectPage = (page: ReactNode) => (
    <SubjectAvailabilityGate>{page}</SubjectAvailabilityGate>
  );

  return (
    <div className="edvera-main-app mathema-app">
      <div className="mathema-viewport">
        <div className="mathema-workspace">
          <div className="mathema-stage">
            <Routes>
              <Route index element={<HomeScreen />} />
              <Route path="subject/:subjectSlug" element={<SubjectDashboardPage />} />
              <Route path="learn" element={subjectPage(<LearnScreen />)} />
              <Route path="learn/:code" element={subjectPage(<ConceptLessonScreen />)} />
              <Route path="notes" element={subjectPage(<NotesListScreen />)} />
              <Route path="corrector" element={subjectPage(<UploadProblemScreen />)} />
              <Route path="mocks" element={subjectPage(<MocksScreen />)} />
              <Route path="mocks/generated" element={subjectPage(<GeneratedAssessmentScreen />)} />
              <Route path="mocks/custom-paper" element={subjectPage(<CustomQuestionPaperScreen />)} />
              <Route path="solve" element={subjectPage(<MathHelperScreen />)} />
              <Route path="helper" element={subjectPage(<MathHelperScreen />)} />
              <Route path="mocks/play/:resultId" element={subjectPage(<MockExamPlayScreen />)} />
              <Route path="mocks/result/:resultId" element={subjectPage(<MockResultDetailScreen />)} />
              <Route path="classes" element={<StudentClassesPage />} />
              <Route path="me" element={<MeScreen />} />
              <Route path="me/settings" element={<SettingsScreen />} />
              <Route path="report" element={subjectPage(<ReportScreen />)} />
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
                    <TeacherWorkspaceSectionPage section="classes" />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/worksheets"
                element={(
                  <TeacherRoute>
                    <TeacherWorkspaceSectionPage section="worksheets" />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/homework"
                element={(
                  <TeacherRoute>
                    <TeacherWorkspaceSectionPage section="homework" />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/students"
                element={(
                  <TeacherRoute>
                    <TeacherWorkspaceSectionPage section="students" />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/announcements"
                element={(
                  <TeacherRoute>
                    <TeacherWorkspaceSectionPage section="announcements" />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/lesson-plans"
                element={(
                  <TeacherRoute>
                    <TeacherWorkspaceSectionPage section="lesson-plans" />
                  </TeacherRoute>
                )}
              />
              <Route
                path="teacher/settings"
                element={(
                  <TeacherRoute>
                    <TeacherSettingsPage />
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
