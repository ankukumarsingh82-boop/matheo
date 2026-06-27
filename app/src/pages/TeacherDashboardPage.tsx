import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookMarked, ClipboardList, Megaphone, NotebookPen, Plus, Sparkles } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import TeacherShell from '../components/teacher/TeacherShell';
import ClassCard from '../components/teacher/ClassCard';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import { useAuth } from '../context/AuthContext';
import { createTeacherClass, fetchTeacherClasses } from '../lib/queries';

const GRADES = ['CLASS_7', 'CLASS_8', 'CLASS_9', 'CLASS_10', 'CLASS_11', 'CLASS_12'];

const CREATION_MATRIX = [
  {
    id: 'lesson-plans',
    label: 'Lesson plan',
    detail: 'Generate an ordered class flow with warm-up, guided practice, and homework.',
    icon: BookMarked,
  },
  {
    id: 'worksheets',
    label: 'Worksheet',
    detail: 'Build editable drafts from NCERT references, pasted questions, or uploads.',
    icon: NotebookPen,
  },
  {
    id: 'homework',
    label: 'Homework',
    detail: 'Publish a worksheet or quick assignment when the class is ready.',
    icon: ClipboardList,
  },
  {
    id: 'announcements',
    label: 'Announcement',
    detail: 'Share reminders, schedule shifts, and classroom updates.',
    icon: Megaphone,
  },
];

function formatGrade(gradeLevel: string | null | undefined) {
  return gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade';
}

export default function TeacherDashboardPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('CLASS_10');
  const classes = useQuery({ queryKey: ['teacher-classes'], queryFn: fetchTeacherClasses });
  const query = (searchParams.get('q') ?? '').trim().toLowerCase();
  const section = searchParams.get('section');

  useEffect(() => {
    if (!section) return;
    document.getElementById(`teacher-section-${section}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [section]);

  const create = useMutation({
    mutationFn: () => createTeacherClass({ name, gradeLevel, subject: 'math' }),
    onSuccess: async (created) => {
      setName('');
      await qc.invalidateQueries({ queryKey: ['teacher-classes'] });
      navigate(`/app/teacher/classes/${created.id}`);
    },
  });

  const filteredClasses = useMemo(() => {
    const rows = classes.data ?? [];
    if (!query) return rows;
    return rows.filter((classRoom) =>
      `${classRoom.name} ${classRoom.subject} ${classRoom.section ?? ''} ${classRoom.gradeLevel ?? ''}`.toLowerCase().includes(query),
    );
  }, [classes.data, query]);

  const totals = useMemo(() => ({
    classes: classes.data?.length ?? 0,
    students: classes.data?.reduce((sum, row) => sum + row.studentCount, 0) ?? 0,
    assignments: classes.data?.reduce((sum, row) => sum + row.assignmentCount, 0) ?? 0,
    pending: classes.data?.reduce((sum, row) => sum + (row.pendingSubmissionsCount ?? 0), 0) ?? 0,
  }), [classes.data]);

  const insightFeed = useMemo(() => {
    const rows = classes.data ?? [];
    if (!rows.length) {
      return [
        { title: 'Create your first class', detail: 'Start with one section so students can join with a live class code.', tone: 'purple' },
        { title: 'Prepare a worksheet draft', detail: 'Use book, chapter, exercise, and question refs to scaffold the next worksheet.', tone: 'blue' },
        { title: 'Open the student pipeline', detail: 'Add one learner by email or share the join code from the class header.', tone: 'green' },
      ];
    }
    const busiest = [...rows].sort((a, b) => (b.pendingSubmissionsCount ?? 0) - (a.pendingSubmissionsCount ?? 0))[0];
    const largest = [...rows].sort((a, b) => b.studentCount - a.studentCount)[0];
    return [
      {
        title: `${rows.length} active class${rows.length === 1 ? '' : 'es'}`,
        detail: `${totals.students} students are currently grouped under your workspace.`,
        tone: 'purple',
      },
      {
        title: busiest ? `${busiest.name} needs attention` : 'Homework queue is clear',
        detail: busiest ? `${busiest.pendingSubmissionsCount ?? 0} pending submissions are still waiting there.` : 'There are no pending submission alerts right now.',
        tone: 'rose',
      },
      {
        title: largest ? `${largest.name} is your largest section` : 'No class roster yet',
        detail: largest ? `${largest.studentCount} students are already enrolled in that class.` : 'Once you add students, their rosters and signals will appear here.',
        tone: 'green',
      },
    ];
  }, [classes.data, totals.students]);

  const studentSignals = useMemo(() => {
    return filteredClasses
      .slice(0, 4)
      .map((classRoom) => ({
        id: classRoom.id,
        title: classRoom.name,
        detail:
          classRoom.pendingSubmissionsCount && classRoom.pendingSubmissionsCount > 0
            ? `${classRoom.pendingSubmissionsCount} homework submissions still need a teacher pass.`
            : `${classRoom.studentCount} students enrolled and ready for the next worksheet.`,
      }));
  }, [filteredClasses]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) create.mutate();
  };

  return (
    <TeacherShell>
      <div className="teacher-stack teacher-stack-lg">
        <section className="teacher-hero-grid">
          <div className="teacher-hero teacher-panel">
            <div className="teacher-eyebrow">Workspace connected</div>
            <div className="teacher-page-head">
              <div>
                <h1>Namaste, {teacherGreetingName(user?.name)}</h1>
                <p className="teacher-muted">
                  Track class readiness, draft NCERT-aligned worksheets, and keep every student signal in one Vedora workspace.
                </p>
              </div>
              <span className="teacher-status-pill"><Sparkles size={14} /> Engine active</span>
            </div>
            <div className="teacher-kpi-strip">
              <MetricCard label="Classes" value={totals.classes} />
              <MetricCard label="Students" value={totals.students} />
              <MetricCard label="Homework" value={totals.assignments} />
              <MetricCard label="Pending" value={totals.pending} />
            </div>
            <div className="teacher-hero-chart">
              <div className="teacher-chart-shell">
                {(filteredClasses.length ? filteredClasses : classes.data ?? []).slice(0, 4).map((classRoom) => (
                  <div className="teacher-progress-row" key={classRoom.id}>
                    <div className="teacher-progress-copy">
                      <strong>{classRoom.name}</strong>
                      <span>{formatGrade(classRoom.gradeLevel)} · {classRoom.studentCount} students</span>
                    </div>
                    <div className="teacher-progress-bar">
                      <span style={{ width: `${Math.min(100, Math.max(12, (classRoom.pendingSubmissionsCount ?? 0) === 0 ? 72 : 96 - (classRoom.pendingSubmissionsCount ?? 0) * 8))}%` }} />
                    </div>
                  </div>
                ))}
                {!classes.isLoading && !(classes.data ?? []).length ? (
                  <div className="teacher-empty teacher-empty-inline">
                    Create a class to unlock homework, announcements, join codes, and student analytics.
                  </div>
                ) : null}
              </div>
            </div>
          </div>
          <aside className="teacher-stack">
            <section className="teacher-panel teacher-create-card">
              <div className="teacher-panel-header">
                <div>
                  <div className="teacher-eyebrow">Create class</div>
                  <h2>Launch a classroom</h2>
                </div>
              </div>
              <form className="teacher-form" onSubmit={submit}>
                <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Class name" />
                <select value={gradeLevel} onChange={(event) => setGradeLevel(event.target.value)}>
                  {GRADES.map((grade) => (
                    <option key={grade} value={grade}>{formatGrade(grade)}</option>
                  ))}
                </select>
                <button className="teacher-button" type="submit" disabled={create.isPending}>
                  <Plus size={16} />
                  {create.isPending ? 'Creating...' : 'Create class'}
                </button>
              </form>
              {create.isError ? <TeacherErrorState error={create.error} title="Class creation failed" /> : null}
            </section>
            <section className="teacher-panel teacher-stack">
              <div className="teacher-panel-header">
                <div>
                  <div className="teacher-eyebrow">Insight feed</div>
                  <h2>What needs attention</h2>
                </div>
              </div>
              {insightFeed.map((item) => (
                <div className={`teacher-signal teacher-tone-${item.tone}`} key={item.title}>
                  <strong>{item.title}</strong>
                  <p>{item.detail}</p>
                </div>
              ))}
            </section>
          </aside>
        </section>

        {classes.isError ? <TeacherErrorState error={classes.error} title="Teacher dashboard could not load" /> : null}

        {!classes.isError && !(classes.data ?? []).length && !classes.isLoading ? (
          <section className="teacher-panel teacher-empty-launch">
            <div>
              <div className="teacher-eyebrow">First-time setup</div>
              <h2>Bring your first class into Vedora</h2>
              <p className="teacher-muted">
                Start with one classroom, then share the join code, post an announcement, and turn your first worksheet draft into homework.
              </p>
            </div>
            <div className="teacher-action-grid">
              {CREATION_MATRIX.map((item) => {
                const Icon = item.icon;
                return (
                  <article className="teacher-action-card" key={item.id}>
                    <span className="teacher-action-icon"><Icon size={20} /></span>
                    <h3>{item.label}</h3>
                    <p>{item.detail}</p>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="teacher-section" id="teacher-section-worksheets">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Creation matrix</div>
              <h2>Teaching tools</h2>
            </div>
          </div>
          <div className="teacher-action-grid">
            {CREATION_MATRIX.map((item) => {
              const Icon = item.icon;
              return (
                <Link className="teacher-action-card" key={item.id} to={`/app/teacher?section=${item.id}`}>
                  <span className="teacher-action-icon"><Icon size={20} /></span>
                  <h3>{item.label}</h3>
                  <p>{item.detail}</p>
                  <span className="teacher-link-row">Open workflow <ArrowRight size={16} /></span>
                </Link>
              );
            })}
          </div>
        </section>

        <section className="teacher-section" id="teacher-section-classes">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Your classes</div>
              <h2>Classroom workspace</h2>
            </div>
            {query ? <span className="teacher-chip subtle">Filtered by “{query}”</span> : null}
          </div>
          <div className="teacher-grid">
            {filteredClasses.map((classRoom) => <ClassCard key={classRoom.id} classRoom={classRoom} />)}
            {!classes.isLoading && !filteredClasses.length ? (
              <div className="teacher-empty teacher-panel">No classes matched the current search.</div>
            ) : null}
          </div>
        </section>

        <section className="teacher-section" id="teacher-section-homework">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Next steps</div>
              <h2>Keep the classroom moving</h2>
            </div>
          </div>
          <div className="teacher-action-grid teacher-action-grid-compact">
            <QuickStepCard title="Add students" detail="Open a class and add students by email or share the join code." target={filteredClasses[0] ? `/app/teacher/classes/${filteredClasses[0].id}` : '/app/teacher?section=classes'} />
            <QuickStepCard title="Share class code" detail="Copy the join link from the class header once a class is created." target={filteredClasses[0] ? `/app/teacher/classes/${filteredClasses[0].id}` : '/app/teacher?section=classes'} />
            <QuickStepCard title="Post announcement" detail="Keep the class informed with reminders, schedules, and homework notes." target={filteredClasses[0] ? `/app/teacher/classes/${filteredClasses[0].id}` : '/app/teacher?section=announcements'} />
            <QuickStepCard title="Publish homework" detail="Turn a worksheet draft into a homework assignment when the roster is ready." target={filteredClasses[0] ? `/app/teacher/classes/${filteredClasses[0].id}` : '/app/teacher?section=homework'} />
          </div>
        </section>

        <section className="teacher-section" id="teacher-section-students">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Student signals</div>
              <h2>Roster pulse</h2>
            </div>
          </div>
          <div className="teacher-two teacher-two-balanced">
            <section className="teacher-panel teacher-stack">
              {studentSignals.length ? studentSignals.map((signal) => (
                <div className="teacher-row teacher-row-soft" key={signal.id}>
                  <div>
                    <strong>{signal.title}</strong>
                    <div className="teacher-muted">{signal.detail}</div>
                  </div>
                  <Link className="teacher-link-row" to={`/app/teacher/classes/${signal.id}`}>
                    Open class
                    <ArrowRight size={16} />
                  </Link>
                </div>
              )) : <div className="teacher-empty">Student signals appear once classes and rosters are active.</div>}
            </section>
            <section className="teacher-panel teacher-stack" id="teacher-section-announcements">
              <div className="teacher-eyebrow">Announcements</div>
              <h2>Open a class first</h2>
              <p className="teacher-muted">
                Announcements, lesson plans, worksheets, and homework publishing are managed inside a class workspace for this release.
              </p>
              {filteredClasses[0] ? (
                <Link className="teacher-button secondary" to={`/app/teacher/classes/${filteredClasses[0].id}`}>
                  Open {filteredClasses[0].name}
                </Link>
              ) : null}
            </section>
          </div>
        </section>

        <section className="teacher-section" id="teacher-section-lesson-plans">
          <div className="teacher-panel teacher-row teacher-row-wrap">
            <div>
              <div className="teacher-eyebrow">Lesson plans</div>
              <h2>Generate in class context</h2>
              <p className="teacher-muted">
                Lesson plan generation now lives inside each classroom so it can use the class grade, subject, roster, and homework trail.
              </p>
            </div>
            {filteredClasses[0] ? (
              <Link className="teacher-button" to={`/app/teacher/classes/${filteredClasses[0].id}`}>
                Open classroom workspace
              </Link>
            ) : null}
          </div>
        </section>
      </div>
    </TeacherShell>
  );
}

function MetricCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="teacher-metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function QuickStepCard({ title, detail, target }: { title: string; detail: string; target: string }) {
  return (
    <Link className="teacher-action-card teacher-action-card-compact" to={target}>
      <h3>{title}</h3>
      <p>{detail}</p>
      <span className="teacher-link-row">Continue <ArrowRight size={16} /></span>
    </Link>
  );
}

function teacherGreetingName(name?: string | null) {
  const trimmed = name?.trim();
  if (!trimmed) return 'Prof. Jha';
  if (/^prof\.?/i.test(trimmed)) return trimmed;
  return `Prof. ${trimmed.split(' ')[0]}`;
}
