import { AxiosError } from 'axios';
import { Link } from 'react-router-dom';

type TeacherErrorAction = {
  label: string;
  onClick?: () => void;
  to?: string;
};

export default function TeacherErrorState({
  error,
  title = 'Teacher workspace unavailable',
  action,
}: {
  error: unknown;
  title?: string;
  action?: TeacherErrorAction;
}) {
  const details = getTeacherErrorDetails(error);

  return (
    <section className="teacher-panel teacher-error-state">
      <h2>{title}</h2>
      <p className="teacher-muted">{details.message}</p>
      {details.status ? <div className="teacher-chip">HTTP {details.status}</div> : null}
      {action?.to ? (
        <Link className="teacher-button secondary" to={action.to}>
          {action.label}
        </Link>
      ) : action ? (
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

export function classLoadErrorAction(error: unknown, refetch: () => void): TeacherErrorAction {
  if (getTeacherErrorDetails(error).status === 403) {
    return { label: 'All classes', to: '/app/teacher' };
  }
  return { label: 'Try again', onClick: refetch };
}
