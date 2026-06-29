import { useQuery } from '@tanstack/react-query';
import { BookOpen, LogOut, School, UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { useAuth } from '../context/AuthContext';
import { fetchMe } from '../lib/queries';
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
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe });

  if (me.error) {
    return (
      <TeacherShell section="settings">
        <TeacherErrorState error={me.error} title="Teacher profile could not load" action={{ label: 'Try again', onClick: () => void me.refetch() }} />
      </TeacherShell>
    );
  }

  const subject = formatSubjectLabel('math');

  return (
    <TeacherShell section="settings">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Settings</h1>
          </div>
        </div>

        <div className="teacher-split-grid">
          <section className="teacher-panel teacher-stack">
            <div className="teacher-summary-grid">
              <div className="teacher-summary-card">
                <div className="teacher-summary-card__label">Name</div>
                <div className="teacher-summary-card__value teacher-truncate">{me.data?.name ?? 'Teacher'}</div>
              </div>
              <div className="teacher-summary-card">
                <div className="teacher-summary-card__label">Email</div>
                <div className="teacher-summary-card__value teacher-truncate">{me.data?.email ?? '—'}</div>
              </div>
              <div className="teacher-summary-card">
                <div className="teacher-summary-card__label">Role</div>
                <div className="teacher-summary-card__value">{me.data?.role ?? 'TEACHER'}</div>
              </div>
            </div>

            <section className="teacher-subpanel teacher-stack">
              <div className="teacher-section-head">
                <div>
                  <h2>Profile</h2>
                </div>
              </div>
              <div className="teacher-feed-item">
                <div className="teacher-feed-item__icon neutral">
                  <UserRound size={16} />
                </div>
                <div className="teacher-stack" style={{ gap: 4 }}>
                  <strong className="teacher-truncate">{me.data?.name ?? 'Teacher'}</strong>
                  <div className="teacher-muted teacher-truncate">{me.data?.email ?? '—'}</div>
                </div>
              </div>
              <div className="teacher-feed-item">
                <div className="teacher-feed-item__icon neutral">
                  <BookOpen size={16} />
                </div>
                <div className="teacher-stack" style={{ gap: 4 }}>
                  <strong>{subject}</strong>
                  <div className="teacher-muted">{me.data?.gradeLevel ? gradeLabels[me.data.gradeLevel] ?? me.data.gradeLevel : 'All school levels'}</div>
                </div>
              </div>
              {me.data?.tenantId ? (
                <div className="teacher-feed-item">
                  <div className="teacher-feed-item__icon neutral">
                    <School size={16} />
                  </div>
                  <div className="teacher-stack" style={{ gap: 4 }}>
                    <strong className="teacher-truncate">{me.data.tenantId}</strong>
                    <div className="teacher-muted">School / tenant</div>
                  </div>
                </div>
              ) : null}
            </section>
          </section>

          <aside className="teacher-stack">
            <section className="teacher-panel teacher-stack">
              <div className="teacher-section-head">
                <div>
                  <h2>Account</h2>
                </div>
              </div>
              <div className="teacher-page-head__meta">
                <Badge variant="chip">{me.data?.role ?? 'TEACHER'}</Badge>
                {me.data?.emailVerifiedAt ? <Badge variant="secondary">Verified</Badge> : null}
              </div>
              <Button onClick={() => void logout()} variant="destructive">
                <LogOut data-icon="inline-start" />
                Sign out
              </Button>
            </section>
          </aside>
        </div>
      </div>
    </TeacherShell>
  );
}
