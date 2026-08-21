import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import PrincipalShell, { PrincipalCopyButton } from '../components/principal/PrincipalShell';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { fetchPrincipalOverview, regeneratePrincipalJoinToken } from '../lib/queries';

export default function PrincipalDashboardPage() {
  const qc = useQueryClient();
  const overview = useQuery({ queryKey: ['principal-overview'], queryFn: fetchPrincipalOverview });
  const regenerate = useMutation({
    mutationFn: regeneratePrincipalJoinToken,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['principal-overview'] });
    },
  });

  const joinToken = overview.data?.school.joinToken;
  const onRegenerate = () => {
    const confirmed = window.confirm(
      'The current teacher join code will stop working immediately. Teachers already in the school stay. Continue?',
    );
    if (!confirmed) return;
    regenerate.mutate();
  };

  return (
    <PrincipalShell title="Overview">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>{overview.data?.school.name ?? 'Your school'}</h1>
            <p className="teacher-muted">A calm snapshot of how the school is doing this week.</p>
          </div>
        </div>

        {overview.error ? (
          <TeacherErrorState error={overview.error} title="School overview could not load" action={{ label: 'Try again', onClick: () => void overview.refetch() }} />
        ) : null}

        <section className="principal-stat-grid">
          <article className="principal-stat-card">
            <strong>{overview.data?.teacherCount ?? '—'}</strong>
            <span className="teacher-muted">Teachers</span>
          </article>
          <article className="principal-stat-card">
            <strong>{overview.data?.studentCount ?? '—'}</strong>
            <span className="teacher-muted">Students</span>
          </article>
          <article className="principal-stat-card">
            <strong>{overview.data?.classCount ?? '—'}</strong>
            <span className="teacher-muted">Classes</span>
          </article>
          <article className="principal-stat-card">
            <strong>{overview.data?.assignmentsPublishedLast7Days ?? '—'}</strong>
            <span className="teacher-muted">Published this week</span>
          </article>
        </section>

        {(overview.data?.unassignedClassCount ?? 0) > 0 ? (
          <section className="principal-warning-card teacher-stack">
            <strong>{overview.data?.unassignedClassCount} class{overview.data?.unassignedClassCount === 1 ? '' : 'es'} need a teacher</strong>
            <p className="teacher-muted">These classes stay with their students and worksheets. They just need someone assigned.</p>
            <Link className="teacher-button" to="/app/principal/classes">Assign teachers</Link>
          </section>
        ) : null}

        {overview.data?.school ? (
          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>Teacher join code</h2>
                <p className="teacher-muted">Teachers enter this code at signup or in settings to join the school.</p>
              </div>
            </div>
            <div className="principal-form-row">
              <code className="teacher-chip">{joinToken || 'No code yet'}</code>
              <PrincipalCopyButton value={joinToken ?? ''} />
              <button
                className="teacher-button ghost"
                disabled={regenerate.isPending}
                onClick={onRegenerate}
                type="button"
              >
                <RefreshCw size={16} />
                {regenerate.isPending ? 'Regenerating…' : joinToken ? 'Regenerate' : 'Generate code'}
              </button>
            </div>
            {regenerate.error ? (
              <TeacherErrorState error={regenerate.error} title="Could not update teacher join code" />
            ) : null}
          </section>
        ) : null}
      </div>
    </PrincipalShell>
  );
}
