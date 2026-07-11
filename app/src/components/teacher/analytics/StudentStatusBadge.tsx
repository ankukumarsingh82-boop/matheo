import type { StudentStatus } from '../../../lib/queries';

const STATUS_LABELS: Record<StudentStatus, string> = {
  AT_RISK: 'Needs attention',
  NEEDS_SUPPORT: 'Watch',
  ON_TRACK: 'On track',
  EXCELLING: 'Excelling',
};

export default function StudentStatusBadge({ status }: { status: StudentStatus }) {
  const tone =
    status === 'AT_RISK'
      ? 'at-risk'
      : status === 'NEEDS_SUPPORT'
        ? 'needs-support'
        : status === 'EXCELLING'
          ? 'excelling'
          : 'on-track';

  return (
    <span className={`teacher-status-pill teacher-status-pill--${tone}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

export function trendLabel(trend: 'IMPROVING' | 'STABLE' | 'DECLINING') {
  if (trend === 'IMPROVING') return '↑ Improving';
  if (trend === 'DECLINING') return '↓ Declining';
  return '→ Stable';
}

export function formatPct(value: number | null) {
  if (value == null) return '—';
  return `${Math.round(value)}%`;
}

export function formatRelativeDate(value: string | null) {
  if (!value) return 'Never';
  const date = new Date(value);
  const diffMs = Date.now() - date.getTime();
  const days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
