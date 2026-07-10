import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Copy, RefreshCw } from 'lucide-react';
import { regenerateClassJoinCode } from '../../lib/queries';
import TeacherErrorState from './TeacherErrorState';

type ClassHubHeaderProps = {
  classId: string;
  className: string;
  subjectLabel: string;
  studentCount: number;
  joinCode?: string | null;
  joinCodeEnabled?: boolean;
};

export default function ClassHubHeader({
  classId,
  className,
  subjectLabel,
  studentCount,
  joinCode,
  joinCodeEnabled = true,
}: ClassHubHeaderProps) {
  const qc = useQueryClient();
  const regenerate = useMutation({
    mutationFn: () => regenerateClassJoinCode(classId),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['teacher-class', classId] });
      await qc.invalidateQueries({ queryKey: ['teacher-classes'] });
    },
  });

  const code = joinCode?.trim().toUpperCase() || null;

  const copyCode = async () => {
    if (!code) return;
    await navigator.clipboard?.writeText(code);
  };

  return (
    <header className="teacher-class-hub-header">
      <p className="teacher-class-hub-header__eyebrow">{subjectLabel}</p>

      <div className="teacher-class-hub-header__title-row">
        <h1>{className}</h1>
        {joinCodeEnabled === false ? (
          <span className="teacher-status-pill muted">Paused</span>
        ) : (
          <span className="teacher-status-pill success">Live</span>
        )}
      </div>

      <p className="teacher-class-hub-header__students teacher-muted">
        Students: {studentCount}
      </p>

      <div className="teacher-class-hub-header__join-row">
        <span className="teacher-class-hub-header__join-label">
          Join Code:{' '}
          <strong className="teacher-class-hub-header__code">{code ?? 'No class code yet'}</strong>
        </span>
        <div className="teacher-class-hub-header__actions">
          <button className="teacher-button secondary" disabled={!code} onClick={() => void copyCode()} type="button">
            <Copy size={16} /> Copy
          </button>
          <button
            className="teacher-button ghost"
            disabled={regenerate.isPending}
            onClick={() => regenerate.mutate()}
            type="button"
          >
            <RefreshCw size={16} /> {code ? 'Regenerate' : 'Generate code'}
          </button>
        </div>
      </div>

      {regenerate.error ? (
        <TeacherErrorState error={regenerate.error} title="Could not update class code" />
      ) : null}
    </header>
  );
}
