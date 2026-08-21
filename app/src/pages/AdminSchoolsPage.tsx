import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ReviewShell } from '../components/admin/review/ReviewShell';
import {
  createAdminPrincipal,
  createAdminSchool,
  fetchAdminSchools,
} from '../lib/queries';
import { apiErrorMessage } from '../lib/api';

export default function AdminSchoolsPage() {
  const qc = useQueryClient();
  const schools = useQuery({ queryKey: ['admin-schools'], queryFn: fetchAdminSchools });
  const [name, setName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [principalName, setPrincipalName] = useState<Record<string, string>>({});
  const [principalEmail, setPrincipalEmail] = useState<Record<string, string>>({});
  const [resetLinks, setResetLinks] = useState<Record<string, string>>({});

  const createSchool = useMutation({
    mutationFn: createAdminSchool,
    onSuccess: () => {
      setName('');
      setContactEmail('');
      void qc.invalidateQueries({ queryKey: ['admin-schools'] });
    },
  });
  const createPrincipal = useMutation({
    mutationFn: ({ tenantId, name: principal, email }: { tenantId: string; name: string; email: string }) =>
      createAdminPrincipal(tenantId, { name: principal, email }),
    onSuccess: (result, variables) => {
      setResetLinks((current) => ({ ...current, [variables.tenantId]: result.resetLink }));
      void qc.invalidateQueries({ queryKey: ['admin-schools'] });
    },
  });

  const onCreateSchool = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    createSchool.mutate({ name: name.trim(), contactEmail: contactEmail.trim() || undefined });
  };

  return (
    <ReviewShell crumbs={[{ label: 'Schools' }]} title="Schools">
      <form className="admin-review__block" onSubmit={onCreateSchool} style={{ display: 'grid', gap: 8, maxWidth: 480 }}>
        <h2 className="admin-review__block-title">Create school</h2>
        <input onChange={(event) => setName(event.target.value)} placeholder="School name" value={name} />
        <input onChange={(event) => setContactEmail(event.target.value)} placeholder="Contact email (optional)" value={contactEmail} />
        <button type="submit">Create</button>
        {createSchool.error ? <p className="admin-review__muted">{apiErrorMessage(createSchool.error)}</p> : null}
      </form>

      {schools.isLoading ? <p className="admin-review__muted">Loading…</p> : null}
      {schools.error ? <p className="admin-review__muted">Failed to load schools.</p> : null}
      {(schools.data?.items ?? []).map((school) => (
        <section className="admin-review__block" key={school.id}>
          <h2 className="admin-review__block-title">{school.name}</h2>
          <p className="admin-review__meta">
            Code {school.code} · Join {school.joinToken} · {school.teacherCount} teachers · {school.principalCount} principals · {school.classCount} classes · {school.studentCount} students
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            <button onClick={() => void navigator.clipboard.writeText(school.joinToken)} type="button">Copy join code</button>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const nextName = principalName[school.id]?.trim();
              const nextEmail = principalEmail[school.id]?.trim();
              if (!nextName || !nextEmail) return;
              createPrincipal.mutate({ tenantId: school.id, name: nextName, email: nextEmail });
            }}
            style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
          >
            <input
              onChange={(event) => setPrincipalName((current) => ({ ...current, [school.id]: event.target.value }))}
              placeholder="Principal name"
              value={principalName[school.id] ?? ''}
            />
            <input
              onChange={(event) => setPrincipalEmail((current) => ({ ...current, [school.id]: event.target.value }))}
              placeholder="Principal email"
              value={principalEmail[school.id] ?? ''}
            />
            <button type="submit">Add principal</button>
          </form>
          {resetLinks[school.id] ? (
            <p className="admin-review__meta">
              Set-password link:{' '}
              <button onClick={() => void navigator.clipboard.writeText(resetLinks[school.id])} type="button">Copy link</button>
              <br />
              <span>{resetLinks[school.id]}</span>
            </p>
          ) : null}
        </section>
      ))}
    </ReviewShell>
  );
}
