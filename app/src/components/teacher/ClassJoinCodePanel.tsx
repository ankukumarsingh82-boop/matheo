import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, RefreshCw } from 'lucide-react';
import { regenerateClassJoinCode } from '../../lib/queries';
import TeacherErrorState from './TeacherErrorState';

type ClassJoinCodePanelProps = {
  classId: string;
  joinCode?: string | null;
  joinCodeEnabled?: boolean;
  compact?: boolean;
};

export default function ClassJoinCodePanel({
  classId,
  joinCode,
  joinCodeEnabled = true,
  compact = false,
}: ClassJoinCodePanelProps) {
  const qc = useQueryClient();
  const regenerate = useMutation({
    mutationFn: () => regenerateClassJoinCode(classId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['teacher-class', classId] });
      await qc.invalidateQueries({ queryKey: ['teacher-classes'] });
    },
  });

  const code = joinCode?.trim().toUpperCase() || null;
  const joinUrl = code ? `${window.location.origin}/app/join-class/${code}` : '';

  const copyCode = async () => {
    if (!code) return;
    await navigator.clipboard?.writeText(code);
  };

  const copyLink = async () => {
    if (!joinUrl) return;
    await navigator.clipboard?.writeText(joinUrl);
  };

  return (
    <section className={`teacher-panel teacher-stack${compact ? ' teacher-join-panel--compact' : ''}`}>
      <div className="teacher-section-head">
        <div>
          <h2>{compact ? 'Class join code' : 'Share with students'}</h2>
          <p className="teacher-muted">
            Students enter this code on their home screen to join your class. It is not the class name.
          </p>
        </div>
        {joinCodeEnabled === false ? (
          <span className="teacher-status-pill muted">Paused</span>
        ) : (
          <span className="teacher-status-pill success">Live</span>
        )}
      </div>

      <div className="teacher-join-card">
        <span className="teacher-join-card__label">Join code</span>
        <strong className="teacher-join-card__code">{code ?? 'No class code yet'}</strong>
        <div className="teacher-inline-summary teacher-text-break">
          <span>{joinUrl || 'Regenerate to create a code students can use.'}</span>
        </div>
      </div>

      <div className="teacher-card-actions">
        <button className="teacher-button secondary" disabled={!code} onClick={() => void copyCode()} type="button">
          <Copy size={16} /> Copy code
        </button>
        <button className="teacher-button secondary" disabled={!joinUrl} onClick={() => void copyLink()} type="button">
          <Copy size={16} /> Copy join link
        </button>
        <button className="teacher-button ghost" disabled={regenerate.isPending} onClick={() => regenerate.mutate()} type="button">
          <RefreshCw size={16} /> {code ? 'Regenerate' : 'Generate code'}
        </button>
      </div>

      {regenerate.error ? (
        <TeacherErrorState error={regenerate.error} title="Could not update class code" />
      ) : null}
    </section>
  );
}
