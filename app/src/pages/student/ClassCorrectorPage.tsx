import { useNavigate, useParams } from 'react-router-dom';
import { ClassLayout } from '../../components/student/ClassLayout';
import { UploadProblemExperience } from '../../components/main/UploadProblemModal';

export default function ClassCorrectorPage() {
  const navigate = useNavigate();
  const { classId = '' } = useParams();

  return (
    <ClassLayout className="app-notes-screen">
      <div className="stitch-page stitch-notes-page">
        <header className="stitch-page-header">
          <h1>AI Corrector</h1>
          <p>Upload a problem or answer sheet for review and get AI feedback.</p>
        </header>
        <UploadProblemExperience
          mode="page"
          onClose={() => navigate(`/app/classes/${classId}`)}
          open
        />
      </div>
    </ClassLayout>
  );
}
