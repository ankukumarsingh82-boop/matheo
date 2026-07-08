import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminDraftEditorScreen } from '../components/admin/AdminDraftEditorScreen';
import { AdminDraftListScreen } from '../components/admin/AdminDraftListScreen';
import { AdminIngestScreen } from '../components/admin/AdminIngestScreen';
import { CustomQuestionPaperScreen } from '../components/main/CustomQuestionPaperScreen';
import { GeneratedAssessmentScreen } from '../components/main/GeneratedAssessmentScreen';
import { AssessmentPlayScreen } from '../components/main/AssessmentPlayScreen';
import { AssessmentResultScreen } from '../components/main/AssessmentResultScreen';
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
              <Route
                path="solve"
                element={(
                  <StudentOnlyRedirect>
                    <MathHelperScreen />
                  </StudentOnlyRedirect>
                )}
              />
              <Route
                path="helper"
                element={(
                  <StudentOnlyRedirect>
                    <MathHelperScreen />
                  </StudentOnlyRedirect>
                )}
              />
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
