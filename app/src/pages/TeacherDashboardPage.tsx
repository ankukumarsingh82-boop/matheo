import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { AlertTriangle, ArrowRight, BookOpen, ClipboardList, Megaphone, Plus, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import ClassCard from '../components/teacher/ClassCard';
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
    if (name.trim()) create.mutate();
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
  const classesNeedingAttention = rows.filter((item) => (item.pendingSubmissionsCount ?? 0) > 0);
  const insights = buildDashboardFeed(rows);
  const firstClassId = rows[0]?.id;

  return (
    <TeacherShell section="dashboard">
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>Teacher Command Center</h1>
            <p className="teacher-muted">Track class readiness, review queues, and the next teaching moves without leaving the workspace.</p>
          </div>
        </div>
        <div className="teacher-metric-grid">
          <MetricCard label="Classes" value={rows.length} tone="primary" />
          <MetricCard label="Students" value={totalStudents} tone="neutral" />
          <MetricCard label="Active Homework" value={totalAssignments} tone="neutral" />
          <MetricCard label="Pending Review" value={totalPending} tone={totalPending ? 'warning' : 'success'} />
          <MetricCard label="Classes Needing Attention" value={classesNeedingAttention.length} tone={classesNeedingAttention.length ? 'warning' : 'success'} />
        </div>

        {!rows.length ? (
          <div className="teacher-dashboard-grid">
            <section className="teacher-panel teacher-stack">
              <h2>Get your first class live</h2>
              <p className="teacher-muted">Create a class, copy the join code, and begin posting homework or announcements from the class workspace.</p>
              <div className="teacher-next-grid">
                <ActionCard icon={<Users size={18} />} title="Add students" body="Once the class exists, you can share the join code or enroll by email." />
                <ActionCard icon={<BookOpen size={18} />} title="Prepare worksheet notes" body="Store NCERT-aligned notes before turning them into homework." />
                <ActionCard icon={<Megaphone size={18} />} title="Post an announcement" body="Use classroom updates for schedule changes, materials, or reminders." />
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
            <div className="teacher-command-grid">
              <section className="teacher-stack">
                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Your classes</h2>
                      <p className="teacher-muted">Open any class to manage homework, students, announcements, and knowledge notes.</p>
                    </div>
                    <Link className="teacher-button secondary" to="/app/teacher/classes">
                      View all
                    </Link>
                  </div>
                  <div className="teacher-class-grid">
                    {rows.slice(0, 6).map((classRoom) => <ClassCard key={classRoom.id} classRoom={classRoom} />)}
                  </div>
                </section>

                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Homework Tracker</h2>
                      <p className="teacher-muted">See which classes are carrying the heaviest review load right now.</p>
                    </div>
                    <Link className="teacher-button ghost" to="/app/teacher/homework">
                      Open tracker <ArrowRight size={16} />
                    </Link>
                  </div>
                  <div className="teacher-class-grid">
                    {rows.slice().sort((a, b) => (b.pendingSubmissionsCount ?? 0) - (a.pendingSubmissionsCount ?? 0)).slice(0, 4).map((classRoom) => (
                      <article className="teacher-class-card" key={classRoom.id}>
                        <div className="teacher-class-card__head">
                          <div className="teacher-stack" style={{ gap: 8 }}>
                            <h3>{classRoom.name}</h3>
                            <div className="teacher-muted">{classRoom.studentCount} students · {classRoom.assignmentCount} homework items</div>
                          </div>
                          <span className={`teacher-status-pill ${(classRoom.pendingSubmissionsCount ?? 0) > 0 ? 'warning' : 'success'}`}>
                            {(classRoom.pendingSubmissionsCount ?? 0) > 0 ? 'Needs review' : 'On track'}
                          </span>
                        </div>
                        <div className="teacher-inline-stats">
                          <InlineStat label="Pending" value={classRoom.pendingSubmissionsCount ?? 0} accent={(classRoom.pendingSubmissionsCount ?? 0) > 0 ? 'warning' : 'success'} />
                          <InlineStat label="Students" value={classRoom.studentCount} />
                          <InlineStat label="Work" value={classRoom.assignmentCount} />
                        </div>
                        <div className="teacher-card-actions">
                          <Link className="teacher-button secondary" to={`/app/teacher/classes/${classRoom.id}?tab=homework`}>Open homework</Link>
                          <Link className="teacher-button ghost" to={`/app/teacher/classes/${classRoom.id}?tab=students`}>Students</Link>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>

                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Next actions</h2>
                      <p className="teacher-muted">Jump straight into the most common teacher flows.</p>
                    </div>
                  </div>
                  <div className="teacher-next-grid">
                    <Link className="teacher-card teacher-card--action" to={firstClassId ? `/app/teacher/classes/${firstClassId}?tab=students` : '/app/teacher/classes'}>
                      <Users size={18} />
                      <h3>Add students</h3>
                      <p className="teacher-muted">Share the join code or enroll by email from any class roster.</p>
                    </Link>
                    <Link className="teacher-card teacher-card--action" to="/app/teacher/worksheets">
                      <BookOpen size={18} />
                      <h3>Prepare worksheets</h3>
                      <p className="teacher-muted">Use class notes and source references before publishing homework.</p>
                    </Link>
                    <Link className="teacher-card teacher-card--action" to="/app/teacher/announcements">
                      <Megaphone size={18} />
                      <h3>Post updates</h3>
                      <p className="teacher-muted">Keep reminders and classroom instructions visible across sections.</p>
                    </Link>
                    <Link className="teacher-card teacher-card--action" to="/app/teacher/students">
                      <ClipboardList size={18} />
                      <h3>Review analytics</h3>
                      <p className="teacher-muted">Open student history and concept weakness directly from the roster.</p>
                    </Link>
                  </div>
                </section>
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
                  <h2>Attention feed</h2>
                  {insights.length ? insights.map((item) => (
                    <div className="teacher-feed-item" key={`${item.title}-${item.body}`}>
                      <div className={`teacher-feed-item__icon ${item.tone}`}>
                        {item.tone === 'warning' ? <AlertTriangle size={16} /> : item.tone === 'success' ? <BookOpen size={16} /> : <Megaphone size={16} />}
                      </div>
                      <div className="teacher-stack" style={{ gap: 4 }}>
                        <strong>{item.title}</strong>
                        <div className="teacher-muted">{item.body}</div>
                      </div>
                    </div>
                  )) : <div className="teacher-empty">Class activity will show here once your first class is active.</div>}
                </section>
              </aside>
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
          <p className="teacher-muted">New classes open with a live join code and ready homework tabs.</p>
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

function MetricCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | number;
  tone: 'primary' | 'neutral' | 'warning' | 'success';
}) {
  return (
    <div className={`teacher-metric-card tone-${tone}`}>
      <div className="teacher-metric-card__label">{label}</div>
      <div className="teacher-metric-card__value">{value}</div>
    </div>
  );
}

function InlineStat({
  label,
  value,
  accent = 'neutral',
}: {
  label: string;
  value: string | number;
  accent?: 'neutral' | 'warning' | 'success';
}) {
  return (
    <div className={`teacher-inline-stat accent-${accent}`}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function ActionCard({
  icon,
  title,
  body,
}: {
  icon: JSX.Element;
  title: string;
  body: string;
}) {
  return (
    <div className="teacher-card teacher-card--action">
      {icon}
      <h3>{title}</h3>
      <p className="teacher-muted">{body}</p>
    </div>
  );
}

function buildDashboardFeed(rows: TeacherClassRow[]) {
  const items = rows.flatMap((classRoom) => {
    const feed = [];
    if ((classRoom.pendingSubmissionsCount ?? 0) > 0) {
      feed.push({
        tone: 'warning' as const,
        title: `${classRoom.name} needs review`,
        body: `${classRoom.pendingSubmissionsCount} submissions are still waiting in the queue.`,
        rank: (classRoom.pendingSubmissionsCount ?? 0) + 10,
      });
    }
    if ((classRoom.assignmentCount ?? 0) > 0) {
      feed.push({
        tone: 'success' as const,
        title: `${classRoom.name} has live work`,
        body: `${classRoom.assignmentCount} homework item${classRoom.assignmentCount === 1 ? '' : 's'} are already in circulation.`,
        rank: classRoom.assignmentCount,
      });
    }
    if (classRoom.joinCodeEnabled && classRoom.joinCode) {
      feed.push({
        tone: 'neutral' as const,
        title: `${classRoom.name} join code is ready`,
        body: `Share ${classRoom.joinCode} with students when you are ready to enroll them.`,
        rank: 1,
      });
    }
    return feed;
  });

  return items.sort((a, b) => b.rank - a.rank).slice(0, 7);
}
