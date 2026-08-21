import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { joinClassByCode, previewClassJoinCode } from '../lib/queries';
import { buildTeacherClassName, formatClassTeacherName, formatSubjectLabel } from '../lib/teacherClassroom';
import '../styles/teacher-dashboard.css';

export default function JoinClassPage() {
  const { joinCode = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const preview = useQuery({ queryKey: ['join-code-preview', joinCode], queryFn: () => previewClassJoinCode(joinCode), enabled: !!joinCode });
  const join = useMutation({
    mutationFn: () => joinClassByCode(joinCode),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['student-classes'] });
      navigate('/app', { replace: true });
    },
  });

  return (
    <div className="teacher-app teacher-app--standalone">
      <div className="teacher-join-layout">
        <section className="teacher-panel teacher-stack teacher-join-panel">
          <div className="teacher-page-head">
            <div>
              <h1>Join class</h1>
            </div>
          </div>
          {preview.error ? <TeacherErrorState error={preview.error} title="Class preview could not load" action={{ label: 'Try again', onClick: () => void preview.refetch() }} /> : null}
          {preview.data ? (
            <>
              <div className="teacher-stack" style={{ gap: 10 }}>
                <h2>{buildTeacherClassName({ gradeLevel: preview.data.gradeLevel, section: preview.data.section, name: preview.data.name })}</h2>
                <div className="teacher-meta">
                  <span className="teacher-chip">{formatSubjectLabel(preview.data.subject)}</span>
                  {preview.data.currentChapter ? <span className="teacher-chip">{preview.data.currentChapter}</span> : null}
                </div>
                <div className="teacher-muted">Teacher: {formatClassTeacherName(preview.data.teacher)}</div>
              </div>
              <button className="teacher-button" type="button" onClick={() => join.mutate()} disabled={join.isPending}>
                <CheckCircle2 size={16} /> Join class
              </button>
              {join.error ? <TeacherErrorState error={join.error} title="Could not join class" /> : null}
            </>
          ) : <div className="teacher-empty">Loading class preview...</div>}
        </section>
      </div>
    </div>
  );
}
