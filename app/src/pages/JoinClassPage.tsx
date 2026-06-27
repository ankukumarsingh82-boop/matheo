import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { useAuth } from '../context/AuthContext';
import { joinClassByCode, previewClassJoinCode } from '../lib/queries';
import '../styles/teacher-dashboard.css';

export default function JoinClassPage() {
  const { joinCode = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const preview = useQuery({ queryKey: ['join-code-preview', joinCode], queryFn: () => previewClassJoinCode(joinCode), enabled: !!joinCode });
  const join = useMutation({
    mutationFn: () => joinClassByCode(joinCode),
    onSuccess: () => navigate('/app', { replace: true }),
  });
  const canJoin = user?.role === 'STUDENT';

  return (
    <div className="teacher-app" data-theme="dark">
      <div className="teacher-content" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '24px' }}>
        <section className="teacher-panel teacher-stack" style={{ maxWidth: 620, width: '100%' }}>
          <div className="teacher-eyebrow">Join classroom</div>
          <div className="teacher-page-head">
            <div>
              <h1>Confirm class details</h1>
              <p className="teacher-muted">This join flow now lives under the authenticated Vedora app.</p>
            </div>
          </div>
          {preview.isError ? <TeacherErrorState error={preview.error} title="Class preview could not load" /> : null}
          {join.isError ? <TeacherErrorState error={join.error} title="Joining class failed" /> : null}
          {preview.data ? (
            <>
              <h2>{preview.data.name}</h2>
              <div className="teacher-meta">
                <span className="teacher-chip">{preview.data.gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade'}</span>
                <span className="teacher-chip">{preview.data.subject}</span>
                {preview.data.section ? <span className="teacher-chip">Section {preview.data.section}</span> : null}
              </div>
              <p className="teacher-muted">Teacher: {preview.data.teacher.name}</p>
              {canJoin ? (
                <button className="teacher-button" type="button" onClick={() => join.mutate()}><CheckCircle2 size={16} /> Join class</button>
              ) : (
                <div className="teacher-empty">Only student accounts can join a class with a join code.</div>
              )}
            </>
          ) : <div className="teacher-empty">Loading class preview...</div>}
        </section>
      </div>
    </div>
  );
}
