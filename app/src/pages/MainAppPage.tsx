import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminDraftEditorScreen } from '../components/admin/AdminDraftEditorScreen';
import { AdminDraftListScreen } from '../components/admin/AdminDraftListScreen';
import { AdminIngestScreen } from '../components/admin/AdminIngestScreen';
import { AdminConsoleGate } from '../components/admin/AdminConsoleGate';
import { AdminReviewTeachersScreen } from '../components/admin/review/AdminReviewTeachersScreen';
import { AdminReviewClassesScreen } from '../components/admin/review/AdminReviewClassesScreen';
import { AdminReviewWorksheetsScreen } from '../components/admin/review/AdminReviewWorksheetsScreen';
import { AdminReviewWorksheetDetailScreen } from '../components/admin/review/AdminReviewWorksheetDetailScreen';
import { AdminReviewStudentsScreen } from '../components/admin/review/AdminReviewStudentsScreen';
import { AdminReviewSubmissionScreen } from '../components/admin/review/AdminReviewSubmissionScreen';
import { AdminCognitiveStudentsScreen } from '../components/admin/cognitive/AdminCognitiveStudentsScreen';
import { AdminCognitiveStudentScreen } from '../components/admin/cognitive/AdminCognitiveStudentScreen';
import AdminSchoolsPage from './AdminSchoolsPage';
import { CustomQuestionPaperScreen } from '../components/main/CustomQuestionPaperScreen';
import { GeneratedAssessmentScreen } from '../components/main/GeneratedAssessmentScreen';
import { AssessmentPlayScreen } from '../components/main/AssessmentPlayScreen';
import { AssessmentResultScreen } from '../components/main/AssessmentResultScreen';
import { MeScreen } from '../components/main/MeScreen';
import { MockExamPlayScreen } from '../components/main/MockExamPlayScreen';
import { MockResultDetailScreen } from '../components/main/MockResultDetailScreen';
import { MocksScreen } from '../components/main/MocksScreen';
import { NotesListScreen } from '../components/main/NotesListScreen';
import { ReportScreen } from '../components/main/ReportScreen';
import { SettingsScreen } from '../components/main/SettingsScreen';
import { UploadProblemScreen } from '../components/main/UploadProblemModal';
import JoinClassPage from './JoinClassPage';
import { HubLayout } from '../components/student/HubLayout';
import { StudentClassRoutes, StudentHomeEntry } from './student/StudentAppRoutes';
import { StudentAwareScreen, StudentOnlyRedirect } from './student/StudentRouteGuards';
import '../styles/student-shell.css';

function StudentProfilePage() {
  return (
    <HubLayout>
      <MeScreen embedded />
    </HubLayout>
  );
}

function StudentSettingsPage() {
  return (
    <HubLayout>
      <SettingsScreen embedded />
    </HubLayout>
  );
}

export default function MainAppPage() {
  return (
    <div className="edvera-main-app mathema-app">
      <div className="mathema-viewport">
        <div className="mathema-workspace">
          <div className="mathema-stage">
            <Routes>
              <Route index element={<StudentHomeEntry />} />
              <Route path="classes" element={<Navigate to="/app" replace />} />
              <Route path="classes/:classId/*" element={<StudentClassRoutes />} />
              <Route path="learn/*" element={<Navigate to="/app" replace />} />

              <Route
                path="notes"
                element={(
                  <StudentOnlyRedirect>
                    <NotesListScreen />
                  </StudentOnlyRedirect>
                )}
              />
              <Route
                path="corrector"
                element={(
                  <StudentOnlyRedirect>
                    <UploadProblemScreen />
                  </StudentOnlyRedirect>
                )}
              />
              <Route
                path="mocks"
                element={(
                  <StudentOnlyRedirect>
                    <MocksScreen />
                  </StudentOnlyRedirect>
                )}
              />
              <Route
                path="mocks/generated"
                element={(
                  <StudentOnlyRedirect>
                    <GeneratedAssessmentScreen />
                  </StudentOnlyRedirect>
                )}
              />
              <Route
                path="mocks/play-assessment/:sessionId"
                element={(
                  <StudentOnlyRedirect>
                    <AssessmentPlayScreen />
                  </StudentOnlyRedirect>
                )}
              />
              <Route
                path="mocks/assessment-result/:sessionId"
                element={(
                  <StudentOnlyRedirect>
                    <AssessmentResultScreen />
                  </StudentOnlyRedirect>
                )}
              />
              <Route
                path="mocks/custom-paper"
                element={(
                  <StudentOnlyRedirect>
                    <CustomQuestionPaperScreen />
                  </StudentOnlyRedirect>
                )}
              />
              <Route path="solve" element={<Navigate to="/app" replace />} />
              <Route path="helper" element={<Navigate to="/app" replace />} />
              <Route
                path="mocks/play/:resultId"
                element={(
                  <StudentOnlyRedirect>
                    <MockExamPlayScreen />
                  </StudentOnlyRedirect>
                )}
              />
              <Route
                path="mocks/result/:resultId"
                element={(
                  <StudentOnlyRedirect>
                    <MockResultDetailScreen />
                  </StudentOnlyRedirect>
                )}
              />

              <Route
                path="me"
                element={(
                  <StudentAwareScreen
                    fallback={<MeScreen />}
                    student={<StudentProfilePage />}
                  />
                )}
              />
              <Route
                path="me/settings"
                element={(
                  <StudentAwareScreen
                    fallback={<SettingsScreen />}
                    student={<StudentSettingsPage />}
                  />
                )}
              />
              <Route path="report" element={<ReportScreen />} />
              <Route path="admin/ingest" element={<AdminIngestScreen />} />
              <Route path="admin/drafts" element={<AdminDraftListScreen />} />
              <Route path="admin/drafts/:id" element={<AdminDraftEditorScreen />} />
              <Route
                path="admin/schools"
                element={(
                  <AdminConsoleGate>
                    <AdminSchoolsPage />
                  </AdminConsoleGate>
                )}
              />
              <Route
                path="admin/cognitive"
                element={(
                  <AdminConsoleGate>
                    <AdminCognitiveStudentsScreen />
                  </AdminConsoleGate>
                )}
              />
              <Route
                path="admin/cognitive/students/:userId"
                element={(
                  <AdminConsoleGate>
                    <AdminCognitiveStudentScreen />
                  </AdminConsoleGate>
                )}
              />
              <Route
                path="admin/review"
                element={(
                  <AdminConsoleGate>
                    <AdminReviewTeachersScreen />
                  </AdminConsoleGate>
                )}
              />
              <Route
                path="admin/review/teachers/:teacherId/classes"
                element={(
                  <AdminConsoleGate>
                    <AdminReviewClassesScreen />
                  </AdminConsoleGate>
                )}
              />
              <Route
                path="admin/review/classes/:classId/worksheets"
                element={(
                  <AdminConsoleGate>
                    <AdminReviewWorksheetsScreen />
                  </AdminConsoleGate>
                )}
              />
              <Route
                path="admin/review/worksheets/:worksheetId"
                element={(
                  <AdminConsoleGate>
                    <AdminReviewWorksheetDetailScreen />
                  </AdminConsoleGate>
                )}
              />
              <Route
                path="admin/review/worksheets/:worksheetId/students"
                element={(
                  <AdminConsoleGate>
                    <AdminReviewStudentsScreen />
                  </AdminConsoleGate>
                )}
              />
              <Route
                path="admin/review/submissions/:submissionId"
                element={(
                  <AdminConsoleGate>
                    <AdminReviewSubmissionScreen />
                  </AdminConsoleGate>
                )}
              />
              <Route path="teacher" element={<Navigate to="/app/teacher" replace />} />
              <Route path="teacher/*" element={<Navigate to="/app/teacher" replace />} />
              <Route path="join-class/:joinCode" element={<JoinClassPage />} />
              <Route path="*" element={<Navigate to="." replace />} />
            </Routes>
          </div>
        </div>
      </div>
    </div>
  );
}
