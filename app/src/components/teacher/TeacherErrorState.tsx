import { AxiosError } from 'axios';

export default function TeacherErrorState({
  error,
  title = 'Teacher workspace unavailable',
  action,
}: {
  error: unknown;
  title?: string;
  action?: { label: string; onClick: () => void };
}) {
  const details = getTeacherErrorDetails(error);

  return (
    <section className="teacher-panel teacher-error-state">
      <h2>{title}</h2>
      <p className="teacher-muted">{details.message}</p>
      {details.status ? <div className="teacher-chip">HTTP {details.status}</div> : null}
      {action ? (
        <button className="teacher-button secondary" onClick={action.onClick} type="button">
          {action.label}
        </button>
      ) : null}
    </section>
  );
}

export function getTeacherErrorDetails(error: unknown) {
  if (error instanceof AxiosError) {
    const status = error.response?.status;
    const rawMessage = error.response?.data?.error?.message ?? error.response?.data?.message ?? error.message;
    return {
      status,
      message: Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage || 'Request failed.',
    };
  }
  if (error instanceof Error) {
    return { status: undefined, message: error.message };
  }
  return { status: undefined, message: 'Something went wrong while loading the teacher workspace.' };
}
