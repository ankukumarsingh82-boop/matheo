import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get } from '../../../lib/api';
import { ReviewShell, ReviewTable } from '../review/ReviewShell';

type StudentRow = {
  id: string;
  name: string | null;
  email: string;
  gradeLevel: string | null;
  conceptDeltaCount: number;
  activeMisconceptionCount: number;
  patternCount: number;
  lastActivityAt: string | null;
};

export function AdminCognitiveStudentsScreen() {
  const [q, setQ] = useState('');
  const [submitted, setSubmitted] = useState('');

  const query = useQuery({
    queryKey: ['admin-cognitive-students', submitted],
    queryFn: () =>
      get<{ items: StudentRow[]; total: number }>(
        `/admin/cognitive/students?limit=200${submitted ? `&q=${encodeURIComponent(submitted)}` : ''}`,
      ),
  });

  const items = query.data?.items ?? [];
  const hint = useMemo(
    () =>
      submitted
        ? `Showing matches for “${submitted}”.`
        : 'Students with concept mastery deltas, active misconceptions/strengths, or consolidation memory.',
    [submitted],
  );

  return (
    <ReviewShell crumbs={[{ label: 'Cognitive / Personalization' }]} title="Students">
      <p className="admin-review__muted" style={{ marginTop: 0 }}>
        {hint} Mastery deltas, evidence chains, and per-chapter memory notes.
      </p>

      <form
        style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(q.trim());
        }}
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name or email"
          aria-label="Search students"
          style={{
            flex: '1 1 220px',
            padding: '8px 10px',
            border: '1px solid #ccc',
            borderRadius: 4,
            fontSize: 13,
          }}
        />
        <button type="submit" className="admin-review__tab">
          Search
        </button>
        {submitted ? (
          <button
            type="button"
            className="admin-review__tab"
            onClick={() => {
              setQ('');
              setSubmitted('');
            }}
          >
            Clear
          </button>
        ) : null}
      </form>

      {query.isLoading ? <p className="admin-review__muted">Loading…</p> : null}
      {query.error ? <p className="admin-review__muted">Failed to load students.</p> : null}

      {query.data ? (
        <ReviewTable
          headers={[
            'Name',
            'Email',
            'Grade',
            'Concept deltas',
            'Active miscs',
            'Patterns',
            'Last activity',
          ]}
        >
          {items.map((row) => (
            <tr key={row.id}>
              <td>
                <Link to={`/app/admin/cognitive/students/${row.id}`}>
                  {row.name ?? '—'}
                </Link>
              </td>
              <td>{row.email}</td>
              <td>{row.gradeLevel ?? '—'}</td>
              <td>{row.conceptDeltaCount}</td>
              <td>{row.activeMisconceptionCount}</td>
              <td>{row.patternCount}</td>
              <td className="admin-review__muted">
                {row.lastActivityAt
                  ? new Date(row.lastActivityAt).toLocaleString()
                  : '—'}
              </td>
            </tr>
          ))}
          {!items.length ? (
            <tr>
              <td colSpan={7} className="admin-review__muted">
                No students with cognitive deltas or memory yet.
              </td>
            </tr>
          ) : null}
        </ReviewTable>
      ) : null}
    </ReviewShell>
  );
}
