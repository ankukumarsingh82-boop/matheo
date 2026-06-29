import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { joinClassByCode, previewClassJoinCode } from '../lib/queries';
import '../styles/teacher-dashboard.css';

export default function JoinClassPage() {
  const { joinCode = '' } = useParams();
  const navigate = useNavigate();
  const preview = useQuery({ queryKey: ['join-code-preview', joinCode], queryFn: () => previewClassJoinCode(joinCode), enabled: !!joinCode });
  const join = useMutation({
    mutationFn: () => joinClassByCode(joinCode),
    onSuccess: () => navigate('/app', { replace: true }),
  });

  return (
    <div className="teacher-app teacher-app--standalone">
      <div className="teacher-join-layout">
        <section className="teacher-panel teacher-stack teacher-join-panel">
          <div className="teacher-page-head">
            <div>
              <h1>Join class</h1>
              <p className="teacher-muted">Confirm the class details before joining from your Vedora account.</p>
            </div>
          </div>
          {preview.error ? <TeacherErrorState error={preview.error} title="Class preview could not load" action={{ label: 'Try again', onClick: () => void preview.refetch() }} /> : null}
          {preview.data ? (
            <>
              <div className="teacher-stack" style={{ gap: 10 }}>
                <h2>{preview.data.name}</h2>
                <div className="teacher-meta">
                  <span className="teacher-chip">{preview.data.gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade'}</span>
                  <span className="teacher-chip">{preview.data.subject}</span>
                  {preview.data.section ? <span className="teacher-chip">Section {preview.data.section}</span> : null}
                </div>
                <div className="teacher-muted">Teacher: {preview.data.teacher.name}</div>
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
