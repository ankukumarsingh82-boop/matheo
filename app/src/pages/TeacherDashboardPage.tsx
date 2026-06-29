import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { AlertTriangle, ArrowRight, BookOpen, ClipboardList, Megaphone, Plus, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { createTeacherClass, fetchTeacherClasses, type TeacherClassRow } from '../lib/queries';

export default function TeacherDashboardPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('CLASS_12');
  const classes = useQuery({ queryKey: ['teacher-classes'], queryFn: fetchTeacherClasses });
  const create = useMutation({
    mutationFn: () => createTeacherClass({ name, gradeLevel, subject: 'math' }),
    onSuccess: async (created) => {
      setName('');
      await qc.invalidateQueries({ queryKey: ['teacher-classes'] });
      navigate(`/app/teacher/classes/${created.id}`);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) {
      create.mutate();
    }
  };

  if (classes.error) {
    return (
      <TeacherShell section="dashboard">
        <TeacherErrorState error={classes.error} title="Teacher dashboard could not load" action={{ label: 'Try again', onClick: () => void classes.refetch() }} />
      </TeacherShell>
    );
  }

  const rows = classes.data ?? [];
  const totalStudents = rows.reduce((sum, item) => sum + item.studentCount, 0);
  const totalAssignments = rows.reduce((sum, item) => sum + item.assignmentCount, 0);
  const totalPending = rows.reduce((sum, item) => sum + (item.pendingSubmissionsCount ?? 0), 0);
  const liveCodes = rows.filter((item) => item.joinCodeEnabled && item.joinCode).length;
  const attentionFeed = buildDashboardFeed(rows);
  const busiestClasses = rows
    .slice()
    .sort((left, right) => (right.pendingSubmissionsCount ?? 0) - (left.pendingSubmissionsCount ?? 0))
    .slice(0, 5);

  return (
    <TeacherShell section="dashboard">
      <div className="teacher-stack teacher-page-stack">
        <PageHeader title="Dashboard" caption="Classes, review queues, and join flow." />
        <MetricStrip
          items={[
            { label: 'Classes', value: rows.length, tone: 'primary' },
            { label: 'Students', value: totalStudents, tone: 'neutral' },
            { label: 'Homework', value: totalAssignments, tone: 'neutral' },
            { label: 'Pending', value: totalPending, tone: totalPending ? 'warning' : 'success' },
            { label: 'Live codes', value: liveCodes, tone: liveCodes ? 'success' : 'neutral' },
          ]}
        />

        {!rows.length ? (
          <div className="teacher-dashboard-grid">
            <section className="teacher-panel teacher-stack">
              <div className="teacher-section-head">
                <div>
                  <h2>Get started</h2>
                </div>
              </div>
              <div className="teacher-empty teacher-empty--left">
                Create a class, share its join code, then start posting homework and announcements.
              </div>
              <div className="teacher-next-grid">
                <ActionLink icon={<Users size={16} />} title="Students" body="Join code or direct add" to="/app/teacher/classes" />
                <ActionLink icon={<BookOpen size={16} />} title="Worksheets" body="Notes and source material" to="/app/teacher/worksheets" />
                <ActionLink icon={<ClipboardList size={16} />} title="Homework" body="Draft, publish, review" to="/app/teacher/homework" />
                <ActionLink icon={<Megaphone size={16} />} title="Announcements" body="Post class updates" to="/app/teacher/announcements" />
              </div>
            </section>
            <CreateClassCard
              createError={create.error}
              createPending={create.isPending}
              gradeLevel={gradeLevel}
              name={name}
              onGradeLevelChange={setGradeLevel}
              onNameChange={setName}
              onSubmit={submit}
            />
          </div>
        ) : (
          <>
            <div className="teacher-dashboard-grid">
              <section className="teacher-panel teacher-stack">
                <div className="teacher-section-head">
                  <div>
                    <h2>Your classes</h2>
                  </div>
                  <Link className="teacher-button ghost" to="/app/teacher/classes">
                    All classes
                  </Link>
                </div>
                <div className="teacher-table-wrap">
                  <table className="teacher-table teacher-table--compact">
                    <thead>
                      <tr>
                        <th>Class</th>
                        <th>Students</th>
                        <th>Homework</th>
                        <th>Pending</th>
                        <th>Join code</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 8).map((classRoom) => (
                        <tr key={classRoom.id}>
                          <td>
                            <div className="teacher-table__title">{classRoom.name}</div>
                            <div className="teacher-table__meta">
                              {formatGradeLabel(classRoom.gradeLevel)}
                              {classRoom.section ? ` • Section ${classRoom.section}` : ''}
                            </div>
                          </td>
                          <td>{classRoom.studentCount}</td>
                          <td>{classRoom.assignmentCount}</td>
                          <td>{classRoom.pendingSubmissionsCount ?? 0}</td>
                          <td>
                            <div className="teacher-table__badge-wrap">
                              <span className={`teacher-status-pill ${classRoom.joinCodeEnabled ? 'success' : 'muted'}`}>
                                {classRoom.joinCodeEnabled ? 'Live' : 'Paused'}
                              </span>
                              <span className="teacher-table__meta teacher-no-wrap">{classRoom.joinCode ?? '—'}</span>
                            </div>
                          </td>
                          <td>
                            <div className="teacher-table__actions">
                              <Link className="teacher-link-inline" to={`/app/teacher/classes/${classRoom.id}`}>
                                Open
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <aside className="teacher-stack">
                <CreateClassCard
                  createError={create.error}
                  createPending={create.isPending}
                  gradeLevel={gradeLevel}
                  name={name}
                  onGradeLevelChange={setGradeLevel}
                  onNameChange={setName}
                  onSubmit={submit}
                />
                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Review queue</h2>
                    </div>
                  </div>
                  {attentionFeed.length ? attentionFeed.map((item) => (
                    <div className="teacher-feed-item" key={`${item.title}-${item.body}`}>
                      <div className={`teacher-feed-item__icon ${item.tone}`}>
                        {item.tone === 'warning' ? <AlertTriangle size={16} /> : item.tone === 'success' ? <BookOpen size={16} /> : <Megaphone size={16} />}
                      </div>
                      <div className="teacher-stack" style={{ gap: 2 }}>
                        <strong className="teacher-truncate">{item.title}</strong>
                        <div className="teacher-muted teacher-wrap">{item.body}</div>
                      </div>
                    </div>
                  )) : <div className="teacher-empty">No classes need attention.</div>}
                </section>
              </aside>
            </div>

            <div className="teacher-command-grid">
              <section className="teacher-panel teacher-stack">
                <div className="teacher-section-head">
                  <div>
                    <h2>Homework queue</h2>
                  </div>
                  <Link className="teacher-button ghost" to="/app/teacher/homework">
                    Homework tracker
                  </Link>
                </div>
                <div className="teacher-table-wrap">
                  <table className="teacher-table teacher-table--compact">
                    <thead>
                      <tr>
                        <th>Class</th>
                        <th>Pending</th>
                        <th>Homework</th>
                        <th>Students</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {busiestClasses.map((classRoom) => (
                        <tr key={classRoom.id}>
                          <td>
                            <div className="teacher-table__title">{classRoom.name}</div>
                            <div className="teacher-table__meta">{classRoom.subject}</div>
                          </td>
                          <td>{classRoom.pendingSubmissionsCount ?? 0}</td>
                          <td>{classRoom.assignmentCount}</td>
                          <td>{classRoom.studentCount}</td>
                          <td>
                            <div className="teacher-table__actions">
                              <Link className="teacher-link-inline" to={`/app/teacher/classes/${classRoom.id}?tab=homework`}>
                                Manage
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="teacher-panel teacher-stack">
                <div className="teacher-section-head">
                  <div>
                    <h2>Next steps</h2>
                  </div>
                </div>
                <div className="teacher-next-grid">
                  <ActionLink icon={<Users size={16} />} title="Students" body="Roster and analytics" to="/app/teacher/students" />
                  <ActionLink icon={<BookOpen size={16} />} title="Worksheets" body="Prepare source material" to="/app/teacher/worksheets" />
                  <ActionLink icon={<Megaphone size={16} />} title="Announcements" body="Post an update" to="/app/teacher/announcements" />
                  <ActionLink icon={<ClipboardList size={16} />} title="Lesson plans" body="Plan reteach blocks" to="/app/teacher/lesson-plans" />
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </TeacherShell>
  );
}

function CreateClassCard({
  name,
  gradeLevel,
  createPending,
  createError,
  onNameChange,
  onGradeLevelChange,
  onSubmit,
}: {
  name: string;
  gradeLevel: string;
  createPending: boolean;
  createError: unknown;
  onNameChange: (value: string) => void;
  onGradeLevelChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <section className="teacher-panel teacher-create-card teacher-stack">
      <div className="teacher-section-head">
        <div>
          <h2>Create class</h2>
        </div>
      </div>
      <form className="teacher-form" onSubmit={onSubmit}>
        <input value={name} onChange={(event) => onNameChange(event.target.value)} placeholder="Class name" />
        <select value={gradeLevel} onChange={(event) => onGradeLevelChange(event.target.value)}>
          {['CLASS_7', 'CLASS_8', 'CLASS_9', 'CLASS_10', 'CLASS_11', 'CLASS_12'].map((grade) => (
            <option key={grade} value={grade}>{grade.replace('CLASS_', 'Class ')}</option>
          ))}
        </select>
        <button className="teacher-button" type="submit" disabled={createPending}>
          <Plus size={16} /> Create class
        </button>
      </form>
      {createError ? <TeacherErrorState error={createError} title="Could not create class" /> : null}
    </section>
  );
}

function MetricStrip({
  items,
}: {
  items: Array<{ label: string; value: string | number; tone: 'primary' | 'success' | 'warning' | 'neutral' }>;
}) {
  return (
    <div className="teacher-metric-grid">
      {items.map((item) => (
        <div className={`teacher-metric-card tone-${item.tone}`} key={item.label}>
          <div className="teacher-metric-card__label">{item.label}</div>
          <div className="teacher-metric-card__value">{item.value}</div>
        </div>
      ))}
    </div>
  );
}

function PageHeader({ title, caption }: { title: string; caption?: string }) {
  return (
    <div className="teacher-page-head">
      <div>
        <h1>{title}</h1>
        {caption ? <p className="teacher-muted">{caption}</p> : null}
      </div>
    </div>
  );
}

function ActionLink({
  icon,
  title,
  body,
  to,
}: {
  icon: JSX.Element;
  title: string;
  body: string;
  to: string;
}) {
  return (
    <Link className="teacher-card teacher-card--action" to={to}>
      <div className="teacher-card__icon">{icon}</div>
      <div className="teacher-stack" style={{ gap: 2 }}>
        <strong>{title}</strong>
        <span className="teacher-muted">{body}</span>
      </div>
      <ArrowRight size={16} />
    </Link>
  );
}

function buildDashboardFeed(rows: TeacherClassRow[]) {
  return rows
    .flatMap((classRoom) => {
      const items = [];
      if ((classRoom.pendingSubmissionsCount ?? 0) > 0) {
        items.push({
          tone: 'warning' as const,
          title: classRoom.name,
          body: `${classRoom.pendingSubmissionsCount} submissions waiting for review.`,
          score: (classRoom.pendingSubmissionsCount ?? 0) + 10,
        });
      }
      if (classRoom.joinCodeEnabled && classRoom.joinCode) {
        items.push({
          tone: 'neutral' as const,
          title: `${classRoom.name} join code`,
          body: `${classRoom.joinCode} is ready to share.`,
          score: 2,
        });
      }
      if (classRoom.assignmentCount > 0) {
        items.push({
          tone: 'success' as const,
          title: `${classRoom.name} live work`,
          body: `${classRoom.assignmentCount} homework item${classRoom.assignmentCount === 1 ? '' : 's'} already posted.`,
          score: classRoom.assignmentCount,
        });
      }
      return items;
    })
    .sort((left, right) => right.score - left.score)
    .slice(0, 6);
}

function formatGradeLabel(value: string | null | undefined) {
  return value ? value.replace('CLASS_', 'Class ') : 'Mixed grade';
}
