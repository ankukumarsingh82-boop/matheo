type TeacherErrorDetails = {
  title: string;
  message: string;
  status?: number | null;
};

export function getTeacherErrorDetails(error: unknown): TeacherErrorDetails {
  const response = error && typeof error === 'object' && 'response' in error ? (error as any).response : null;
  const status = typeof response?.status === 'number' ? response.status : null;
  const messageSource = response?.data?.error?.message ?? response?.data?.message ?? (error as any)?.message;
  const message = Array.isArray(messageSource)
    ? messageSource.join('; ')
    : typeof messageSource === 'string' && messageSource.trim()
      ? messageSource
      : 'Something went wrong while loading the teacher workspace.';
  return {
    title: status ? `Request failed (${status})` : 'Unable to load this view',
    message,
    status,
  };
}

export default function TeacherErrorState({
  error,
  title,
  actionLabel,
  onAction,
}: {
  error: unknown;
  title?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const details = getTeacherErrorDetails(error);

  return (
    <section className="teacher-panel teacher-error-state">
      <div className="teacher-eyebrow">{details.status ? `Status ${details.status}` : 'Teacher workspace'}</div>
      <h2>{title ?? details.title}</h2>
      <p className="teacher-muted">{details.message}</p>
      {onAction && actionLabel ? (
        <button className="teacher-button secondary" type="button" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
    </section>
  );
}
