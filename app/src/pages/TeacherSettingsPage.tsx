import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, LogOut, School, UserRound } from 'lucide-react';
import { FormEvent, useState } from 'react';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { useAuth } from '../context/AuthContext';
import { fetchMe, joinSchoolByCode } from '../lib/queries';
import { formatSubjectLabel } from '../lib/teacherClassroom';

const gradeLabels: Record<string, string> = {
  CLASS_7: 'Class 7',
  CLASS_8: 'Class 8',
  CLASS_9: 'Class 9',
  CLASS_10: 'Class 10',
  CLASS_11: 'Class 11',
  CLASS_12: 'Class 12',
};

export default function TeacherSettingsPage() {
  const { logout } = useAuth();
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });
  const [joinCode, setJoinCode] = useState('');
  const join = useMutation({
    mutationFn: joinSchoolByCode,
    onSuccess: () => {
      setJoinCode('');
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });

  if (me.error) {
    return (
      <TeacherShell backLabel="All classes" backTo="/app/teacher" title="Settings">
        <TeacherErrorState error={me.error} title="Teacher profile could not load" action={{ label: 'Try again', onClick: () => void me.refetch() }} />
      </TeacherShell>
    );
  }

  const subject = formatSubjectLabel('math');
  const gradeLabel = me.data?.gradeLevel ? gradeLabels[me.data.gradeLevel] ?? me.data.gradeLevel : 'All school levels';

  return (
    <TeacherShell backLabel="All classes" backTo="/app/teacher" title="Settings">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Settings</h1>
            <p className="teacher-muted">Your profile, school membership, and account.</p>
          </div>
        </div>

        <div className="teacher-split-grid">
          <section className="teacher-panel teacher-stack">
            <section className="teacher-subpanel teacher-stack">
              <div className="teacher-section-head">
                <div>
                  <h2>Profile</h2>
                  <p className="teacher-muted">How students and the school see you.</p>
                </div>
              </div>
              <div className="teacher-feed-item">
                <div className="teacher-feed-item__icon neutral">
                  <UserRound size={16} />
                </div>
                <div className="teacher-stack" style={{ gap: 4 }}>
                  <span className="teacher-join-card__label">Teacher</span>
                  <strong className="teacher-truncate">{me.data?.name ?? 'Teacher'}</strong>
                  <div className="teacher-muted teacher-truncate">{me.data?.email ?? '—'}</div>
                </div>
              </div>
              <div className="teacher-feed-item">
                <div className="teacher-feed-item__icon neutral">
                  <BookOpen size={16} />
                </div>
                <div className="teacher-stack" style={{ gap: 4 }}>
                  <span className="teacher-join-card__label">Subject</span>
                  <strong>{subject}</strong>
                  <div className="teacher-muted">{gradeLabel}</div>
                </div>
              </div>
            </section>

            {me.data?.tenant ? (
              <section className="teacher-join-card teacher-stack">
                <span className="teacher-join-card__label">School</span>
                <strong className="teacher-join-card__code">{me.data.tenant.name}</strong>
                <p className="teacher-muted">You are linked to this school. Classes you create stay with it.</p>
              </section>
            ) : (
              <form
                className="teacher-join-entry teacher-form"
                onSubmit={(event: FormEvent) => {
                  event.preventDefault();
                  if (!joinCode.trim()) return;
                  join.mutate(joinCode.trim());
                }}
              >
                <div className="teacher-section-head">
                  <div>
                    <h2>Join a school</h2>
                    <p className="teacher-muted">Ask your principal for the school join code, then paste it here.</p>
                  </div>
                </div>
                <div className="teacher-join-card">
                  <span className="teacher-join-card__label">School join code</span>
                  <div className="teacher-join-entry__row">
                    <input
                      autoCapitalize="characters"
                      autoComplete="off"
                      disabled={join.isPending}
                      onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                      placeholder="ABCD1234"
                      spellCheck={false}
                      value={joinCode}
                    />
                    <button className="teacher-button" disabled={join.isPending || !joinCode.trim()} type="submit">
                      <School size={16} />
                      {join.isPending ? 'Joining…' : 'Join school'}
                    </button>
                  </div>
                </div>
                {join.error ? <TeacherErrorState error={join.error} title="Could not join school" /> : null}
              </form>
            )}
          </section>

          <aside className="teacher-stack">
            <section className="teacher-panel teacher-stack">
              <div className="teacher-section-head">
                <div>
                  <h2>Account</h2>
                  <p className="teacher-muted">Sign-in status for this teacher login.</p>
                </div>
              </div>
              <div className="teacher-page-head__meta">
                <span className="teacher-status-pill">{me.data?.role ?? 'TEACHER'}</span>
                {me.data?.emailVerifiedAt ? <span className="teacher-status-pill success">Verified</span> : (
                  <span className="teacher-status-pill muted">Email not verified</span>
                )}
              </div>
              <button className="teacher-button ghost" onClick={() => void logout()} type="button">
                <LogOut size={16} />
                Sign out
              </button>
            </section>
          </aside>
        </div>
      </div>
    </TeacherShell>
  );
}
