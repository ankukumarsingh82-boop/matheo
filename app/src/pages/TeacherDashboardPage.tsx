import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookMarked, ClipboardList, GraduationCap, Megaphone, NotebookPen, Plus, Sparkles, Users } from 'lucide-react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import ClassAnnouncementPanel from '../components/teacher/ClassAnnouncementPanel';
import ClassAssignmentPanel from '../components/teacher/ClassAssignmentPanel';
import ClassCard from '../components/teacher/ClassCard';
import ClassStudentList from '../components/teacher/ClassStudentList';
import ClassWorksheetPanel from '../components/teacher/ClassWorksheetPanel';
import LessonPlanPanel from '../components/teacher/LessonPlanPanel';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import { useAuth } from '../context/AuthContext';
import {
  createTeacherClass,
  fetchClassAnnouncements,
  fetchTeacherClass,
  fetchTeacherClasses,
  type TeacherClassRow,
} from '../lib/queries';

const GRADES = ['CLASS_7', 'CLASS_8', 'CLASS_9', 'CLASS_10', 'CLASS_11', 'CLASS_12'];

const CREATION_MATRIX = [
  {
    id: 'lesson-plans',
    label: 'Lesson Plan',
    detail: 'Generate an ordered teaching flow with warm-up, guided practice, and homework cues.',
    icon: BookMarked,
    to: '/app/teacher/lesson-plans',
  },
  {
    id: 'worksheets',
    label: 'Worksheet',
    detail: 'Build editable drafts from NCERT references, pasted questions, or self-uploaded files.',
    icon: NotebookPen,
    to: '/app/teacher/worksheets',
  },
  {
    id: 'homework',
    label: 'Homework',
    detail: 'Publish direct assignments or convert worksheet drafts into class homework.',
    icon: ClipboardList,
    to: '/app/teacher/homework',
  },
  {
    id: 'announcements',
    label: 'Announcement',
    detail: 'Keep classrooms synced with reminders, schedules, and quick instructional notes.',
    icon: Megaphone,
    to: '/app/teacher/announcements',
  },
];

type WorkspaceSection = 'dashboard' | 'classes' | 'worksheets' | 'homework' | 'students' | 'announcements' | 'lesson-plans';

function formatGrade(gradeLevel: string | null | undefined) {
  return gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade';
}

function getSectionFromPath(pathname: string): WorkspaceSection {
  if (pathname.endsWith('/teacher/classes')) return 'classes';
  if (pathname.endsWith('/teacher/worksheets')) return 'worksheets';
  if (pathname.endsWith('/teacher/homework')) return 'homework';
  if (pathname.endsWith('/teacher/students')) return 'students';
  if (pathname.endsWith('/teacher/announcements')) return 'announcements';
  if (pathname.endsWith('/teacher/lesson-plans')) return 'lesson-plans';
  return 'dashboard';
}

export default function TeacherDashboardPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [name, setName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('CLASS_12');
  const section = getSectionFromPath(location.pathname);
  const classes = useQuery({ queryKey: ['teacher-classes'], queryFn: fetchTeacherClasses });
  const query = (searchParams.get('q') ?? '').trim().toLowerCase();
  const selectedClassIdFromUrl = searchParams.get('classId') ?? '';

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
    const filtered = query ? rows.filter((classRoom) =>
      `${classRoom.name} ${classRoom.subject} ${classRoom.section ?? ''} ${classRoom.gradeLevel ?? ''}`.toLowerCase().includes(query),
    ) : rows;
    return [...filtered].sort((a, b) =>
      (b.studentCount - a.studentCount) ||
      ((b.activeHomeworkCount ?? 0) - (a.activeHomeworkCount ?? 0)) ||
      ((b.announcementCount ?? 0) - (a.announcementCount ?? 0)) ||
      Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    );
  }, [classes.data, query]);

  const selectedClass = useMemo(() => {
    if (!filteredClasses.length) return null;
    return filteredClasses.find((classRoom) => classRoom.id === selectedClassIdFromUrl) ?? filteredClasses[0];
  }, [filteredClasses, selectedClassIdFromUrl]);

  useEffect(() => {
    if (!selectedClass || selectedClass.id === selectedClassIdFromUrl) return;
    const next = new URLSearchParams(searchParams);
    next.set('classId', selectedClass.id);
    setSearchParams(next, { replace: true });
  }, [searchParams, selectedClass, selectedClassIdFromUrl, setSearchParams]);

  const selectedClassDetails = useQuery({
    queryKey: ['teacher-class', selectedClass?.id],
    queryFn: () => fetchTeacherClass(selectedClass!.id),
    enabled: !!selectedClass?.id,
  });

  const announcementQueries = useQueries({
    queries: (filteredClasses.slice(0, 4) ?? []).map((classRoom) => ({
      queryKey: ['class-announcements', classRoom.id],
      queryFn: () => fetchClassAnnouncements(classRoom.id),
    })),
  });

  const totals = useMemo(() => ({
    classes: classes.data?.length ?? 0,
    students: classes.data?.reduce((sum, row) => sum + row.studentCount, 0) ?? 0,
    activeHomework: classes.data?.reduce((sum, row) => sum + (row.activeHomeworkCount ?? 0), 0) ?? 0,
    pendingSubmissions: classes.data?.reduce((sum, row) => sum + (row.pendingSubmissionsCount ?? 0), 0) ?? 0,
    weakConcepts: classes.data?.reduce((sum, row) => sum + (row.weakConceptCount ?? 0) + (row.veryWeakConceptCount ?? 0), 0) ?? 0,
  }), [classes.data]);

  const recentAnnouncements = useMemo(() => {
    const rows = filteredClasses.slice(0, 4);
    return announcementQueries
      .flatMap((queryResult, index) => (queryResult.data ?? []).map((item) => ({
        ...item,
        className: rows[index]?.name ?? 'Classroom',
        classId: rows[index]?.id ?? '',
      })))
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
      .slice(0, 6);
  }, [announcementQueries, filteredClasses]);

  const attentionFeed = useMemo(() => {
    const rows = filteredClasses.length ? filteredClasses : classes.data ?? [];
    const pendingLeader = [...rows].sort((a, b) => (b.pendingSubmissionsCount ?? 0) - (a.pendingSubmissionsCount ?? 0))[0];
    const weakLeader = [...rows].sort((a, b) => ((b.weakConceptCount ?? 0) + (b.veryWeakConceptCount ?? 0)) - ((a.weakConceptCount ?? 0) + (a.veryWeakConceptCount ?? 0)))[0];
    const announcementLeader = [...rows].sort((a, b) => (b.announcementCount ?? 0) - (a.announcementCount ?? 0))[0];

    if (!rows.length) {
      return [
        { title: 'Create your first class', detail: 'Start with one section so students can join through a live class code.', tone: 'purple' },
        { title: 'Draft the first worksheet', detail: 'Use the worksheet builder to turn chapter refs into editable questions.', tone: 'blue' },
        { title: 'Post a class update', detail: 'Announcements will appear here as soon as the first classroom is active.', tone: 'green' },
      ];
    }

    return [
      {
        title: pendingLeader?.pendingSubmissionsCount ? `${pendingLeader.name} has a review queue` : 'Submission queue is calm',
        detail: pendingLeader?.pendingSubmissionsCount
          ? `${pendingLeader.pendingSubmissionsCount} submissions still need a teacher pass.`
          : 'No pending homework submissions are waiting right now.',
        tone: 'rose',
      },
      {
        title: weakLeader ? `${weakLeader.name} needs concept repair` : 'Weak concept signals will appear here',
        detail: weakLeader
          ? `${(weakLeader.weakConceptCount ?? 0) + (weakLeader.veryWeakConceptCount ?? 0)} weak or very weak concept flags are active there.`
          : 'Mastery signals will show up once student attempts are flowing in.',
        tone: 'purple',
      },
      {
        title: announcementLeader ? `${announcementLeader.name} is actively broadcasting` : 'Announcement board is waiting',
        detail: announcementLeader?.announcementCount
          ? `${announcementLeader.announcementCount} classroom announcements are already published.`
          : 'Post an announcement from any class to populate the feed.',
        tone: 'green',
      },
    ];
  }, [classes.data, filteredClasses]);

  const teacherName = teacherGreetingName(user?.name);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) create.mutate();
  };

  return (
    <TeacherShell>
      <div className="teacher-stack teacher-stack-lg">
        {(section === 'dashboard' || section === 'classes') ? (
          <section className="teacher-hero-grid">
            <div className="teacher-hero teacher-panel">
              <div className="teacher-eyebrow">Workspace connected</div>
              <div className="teacher-page-head">
                <div>
                  <h1>{section === 'dashboard' ? `Namaste, ${teacherName}` : teacherName}</h1>
                  <p className="teacher-muted">
                    Vedora keeps classes, homework, lesson plans, announcements, and student signals in one teacher workspace.
                  </p>
                </div>
                <span className="teacher-status-pill"><Sparkles size={14} /> Engine active</span>
              </div>
              <div className="teacher-kpi-strip teacher-kpi-strip-5">
                <MetricCard label="Total classes" value={totals.classes} />
                <MetricCard label="Total students" value={totals.students} />
                <MetricCard label="Active homework" value={totals.activeHomework} />
                <MetricCard label="Pending submissions" value={totals.pendingSubmissions} />
                <MetricCard label="Weak concepts" value={totals.weakConcepts} />
              </div>
              <div className="teacher-hero-chart">
                <div className="teacher-chart-shell">
                  {(filteredClasses.length ? filteredClasses : classes.data ?? []).slice(0, 6).map((classRoom) => (
                    <div className="teacher-progress-row" key={classRoom.id}>
                      <div className="teacher-progress-copy">
                        <div>
                          <strong>{classRoom.name}</strong>
                          <span>{formatGrade(classRoom.gradeLevel)} · {classRoom.studentCount} students</span>
                        </div>
                        <span>{classRoom.activeHomeworkCount ?? 0} live homework</span>
                      </div>
                      <div className="teacher-progress-bar">
                        <span style={{ width: `${Math.max(14, Math.min(100, ((classRoom.weakConceptCount ?? 0) + (classRoom.veryWeakConceptCount ?? 0) + (classRoom.pendingSubmissionsCount ?? 0)) > 0 ? 78 - (((classRoom.weakConceptCount ?? 0) + (classRoom.veryWeakConceptCount ?? 0) + (classRoom.pendingSubmissionsCount ?? 0)) * 2) : 84))}%` }} />
                      </div>
                    </div>
                  ))}
                  {!classes.isLoading && !(classes.data ?? []).length ? (
                    <div className="teacher-empty teacher-empty-inline">
                      Create a class to unlock class codes, student analytics, homework, and announcements.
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
                    <div className="teacher-eyebrow">Attention feed</div>
                    <h2>What needs your eye</h2>
                  </div>
                </div>
                {attentionFeed.map((item) => (
                  <div className={`teacher-signal teacher-tone-${item.tone}`} key={item.title}>
                    <strong>{item.title}</strong>
                    <p>{item.detail}</p>
                  </div>
                ))}
              </section>
            </aside>
          </section>
        ) : null}

        {classes.isError ? <TeacherErrorState error={classes.error} title="Teacher dashboard could not load" /> : null}

        {!classes.isError && !(classes.data ?? []).length && !classes.isLoading ? (
          <section className="teacher-panel teacher-empty-launch">
            <div>
              <div className="teacher-eyebrow">Teacher setup</div>
              <h2>Bring your first Class 12 workspace into Vedora</h2>
              <p className="teacher-muted">
                Create a class, share its join code, then use worksheets, homework, and announcements from that live classroom.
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

        {section === 'dashboard' ? (
          <>
            <section className="teacher-section">
              <div className="teacher-panel-header">
                <div>
                  <div className="teacher-eyebrow">Your classes</div>
                  <h2>Class intelligence grid</h2>
                </div>
                {query ? <span className="teacher-chip subtle">Filtered by "{query}"</span> : null}
              </div>
              <div className="teacher-grid">
                {filteredClasses.slice(0, 6).map((classRoom) => <ClassCard key={classRoom.id} classRoom={classRoom} />)}
              </div>
            </section>

            <section className="teacher-two teacher-two-balanced">
              <section className="teacher-panel teacher-stack">
                <div className="teacher-panel-header">
                  <div>
                    <div className="teacher-eyebrow">Homework tracker</div>
                    <h2>Live class pipeline</h2>
                  </div>
                </div>
                {(filteredClasses.length ? filteredClasses : classes.data ?? []).slice(0, 5).map((classRoom) => (
                  <div className="teacher-row teacher-row-soft" key={classRoom.id}>
                    <div>
                      <strong>{classRoom.name}</strong>
                      <div className="teacher-muted">
                        {classRoom.activeHomeworkCount ?? 0} active homework · {classRoom.pendingSubmissionsCount ?? 0} pending submissions
                      </div>
                    </div>
                    <Link className="teacher-link-row" to={`/app/teacher/classes/${classRoom.id}?tab=homework`}>
                      Open homework
                      <ArrowRight size={16} />
                    </Link>
                  </div>
                ))}
              </section>

              <section className="teacher-panel teacher-stack">
                <div className="teacher-panel-header">
                  <div>
                    <div className="teacher-eyebrow">Recent announcements</div>
                    <h2>Classroom broadcast trail</h2>
                  </div>
                </div>
                {recentAnnouncements.length ? recentAnnouncements.map((item) => (
                  <div className="teacher-subpanel teacher-stack" key={item.id}>
                    <div className="teacher-row teacher-row-wrap">
                      <div>
                        <strong>{item.title}</strong>
                        <div className="teacher-muted">{item.className}</div>
                      </div>
                      {item.pinned ? <span className="teacher-chip subtle">Pinned</span> : null}
                    </div>
                    <p className="teacher-muted">{item.body}</p>
                  </div>
                )) : <div className="teacher-empty">Announcements will appear once a class posts them.</div>}
              </section>
            </section>

            <section className="teacher-two">
              <section className="teacher-panel teacher-stack">
                <div className="teacher-panel-header">
                  <div>
                    <div className="teacher-eyebrow">Student pipeline</div>
                    <h2>Roster and join flow</h2>
                  </div>
                </div>
                {(filteredClasses.length ? filteredClasses : classes.data ?? []).slice(0, 5).map((classRoom) => (
                  <div className="teacher-row teacher-row-soft" key={classRoom.id}>
                    <div>
                      <strong>{classRoom.name}</strong>
                      <div className="teacher-muted">
                        {classRoom.studentCount} students · join code {classRoom.joinCode ?? 'not generated'}
                      </div>
                    </div>
                    <Link className="teacher-link-row" to={`/app/teacher/classes/${classRoom.id}?tab=students`}>
                      Open roster
                      <ArrowRight size={16} />
                    </Link>
                  </div>
                ))}
              </section>

              <section className="teacher-panel teacher-stack">
                <div className="teacher-panel-header">
                  <div>
                    <div className="teacher-eyebrow">Creation matrix</div>
                    <h2>Teacher tools</h2>
                  </div>
                </div>
                <div className="teacher-action-grid teacher-action-grid-compact">
                  {CREATION_MATRIX.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link className="teacher-action-card teacher-action-card-compact" key={item.id} to={item.to}>
                        <span className="teacher-action-icon"><Icon size={20} /></span>
                        <h3>{item.label}</h3>
                        <p>{item.detail}</p>
                        <span className="teacher-link-row">Open workflow <ArrowRight size={16} /></span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            </section>
          </>
        ) : null}

        {section === 'classes' ? (
          <section className="teacher-two teacher-two-balanced teacher-section-split">
            <section className="teacher-stack">
              <div className="teacher-panel-header">
                <div>
                  <div className="teacher-eyebrow">Your classes</div>
                  <h2>All classroom workspaces</h2>
                </div>
                {query ? <span className="teacher-chip subtle">Filtered by "{query}"</span> : null}
              </div>
              <div className="teacher-grid">
                {filteredClasses.map((classRoom) => <ClassCard key={classRoom.id} classRoom={classRoom} />)}
                {!classes.isLoading && !filteredClasses.length ? (
                  <div className="teacher-empty teacher-panel">No classes matched the current search.</div>
                ) : null}
              </div>
            </section>
            <aside className="teacher-stack">
              <section className="teacher-panel teacher-stack">
                <div className="teacher-eyebrow">Next steps</div>
                <h2>Keep the classroom moving</h2>
                <QuickStepCard title="Add students" detail="Open a class roster and add students by email or share the join code." target={selectedClass ? `/app/teacher/classes/${selectedClass.id}?tab=students` : '/app/teacher/students'} />
                <QuickStepCard title="Share class code" detail="Copy the join link from the class header and onboard the next batch quickly." target={selectedClass ? `/app/teacher/classes/${selectedClass.id}?tab=students` : '/app/teacher/classes'} />
                <QuickStepCard title="Post announcement" detail="Push reminders and schedules straight into the active classroom." target={selectedClass ? `/app/teacher/classes/${selectedClass.id}?tab=announcements` : '/app/teacher/announcements'} />
                <QuickStepCard title="Publish homework" detail="Turn a worksheet draft into homework once the class is ready." target={selectedClass ? `/app/teacher/classes/${selectedClass.id}?tab=worksheets` : '/app/teacher/homework'} />
              </section>
            </aside>
          </section>
        ) : null}

        {section !== 'dashboard' && section !== 'classes' ? (
          <SectionWorkspace
            classes={filteredClasses}
            isClassesLoading={classes.isLoading}
            selectedClass={selectedClass}
            selectedClassDetails={selectedClassDetails.data ?? undefined}
            onSelectClass={(classId) => {
              const next = new URLSearchParams(searchParams);
              next.set('classId', classId);
              setSearchParams(next);
            }}
            section={section}
          />
        ) : null}
      </div>
    </TeacherShell>
  );
}

function SectionWorkspace({
  classes,
  isClassesLoading,
  selectedClass,
  selectedClassDetails,
  onSelectClass,
  section,
}: {
  classes: TeacherClassRow[];
  isClassesLoading: boolean;
  selectedClass: TeacherClassRow | null;
  selectedClassDetails: TeacherClassRow | undefined;
  onSelectClass: (classId: string) => void;
  section: Exclude<WorkspaceSection, 'dashboard' | 'classes'>;
}) {
  const copyBySection: Record<Exclude<WorkspaceSection, 'dashboard' | 'classes'>, { eyebrow: string; title: string; detail: string }> = {
    worksheets: {
      eyebrow: 'Worksheet studio',
      title: 'Build and refine worksheet drafts',
      detail: 'Use a class context so book references, published homework, and uploads stay attached to the right roster.',
    },
    homework: {
      eyebrow: 'Homework board',
      title: 'Track drafts, published work, and closed assignments',
      detail: 'Choose a classroom to see direct assignments and worksheet-based homework in one place.',
    },
    students: {
      eyebrow: 'Student monitor',
      title: 'Manage rosters and open analytics',
      detail: 'Add students, copy the join link, regenerate the class code, and jump into student-level performance history.',
    },
    announcements: {
      eyebrow: 'Announcement desk',
      title: 'Post and maintain classroom updates',
      detail: 'Announcements are class-scoped in this release so each section keeps its own communication trail.',
    },
    'lesson-plans': {
      eyebrow: 'Lesson planner',
      title: 'Generate teachable class flows',
      detail: 'Lesson plans stay inside class context so topic, grade, and homework follow-up remain aligned.',
    },
  };

  const copy = copyBySection[section];

  if (!classes.length && !isClassesLoading) {
    return (
      <section className="teacher-panel teacher-stack">
        <div className="teacher-eyebrow">{copy.eyebrow}</div>
        <h2>{copy.title}</h2>
        <p className="teacher-muted">{copy.detail}</p>
        <div className="teacher-empty">Open a class first by creating one from the workspace.</div>
      </section>
    );
  }

  return (
    <div className="teacher-two teacher-two-balanced">
      <section className="teacher-panel teacher-stack">
        <div className="teacher-panel-header">
          <div>
            <div className="teacher-eyebrow">{copy.eyebrow}</div>
            <h2>{copy.title}</h2>
          </div>
        </div>
        <p className="teacher-muted">{copy.detail}</p>
        <div className="teacher-class-selector-grid">
          {classes.map((classRoom) => (
            <button
              className={`teacher-selector-card ${selectedClass?.id === classRoom.id ? 'is-active' : ''}`}
              key={classRoom.id}
              onClick={() => onSelectClass(classRoom.id)}
              type="button"
            >
              <div className="teacher-row teacher-row-wrap">
                <div>
                  <strong>{classRoom.name}</strong>
                  <div className="teacher-muted">{formatGrade(classRoom.gradeLevel)} · {classRoom.studentCount} students</div>
                </div>
                <span className="teacher-chip subtle">{classRoom.joinCode ?? 'No code'}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="teacher-stack">
        {selectedClass ? (
          <>
            <section className="teacher-panel teacher-stack">
              <div className="teacher-panel-header">
                <div>
                  <div className="teacher-eyebrow">Selected class</div>
                  <h2>{selectedClass.name}</h2>
                </div>
                <Link className="teacher-link-row" to={`/app/teacher/classes/${selectedClass.id}`}>
                  Open full class page
                  <ArrowRight size={16} />
                </Link>
              </div>
              <div className="teacher-stats">
                <MetricSurface icon={Users} label="Students" value={selectedClass.studentCount} />
                <MetricSurface icon={ClipboardList} label="Homework" value={selectedClass.assignmentCount} />
                <MetricSurface icon={GraduationCap} label="Weak concepts" value={(selectedClass.weakConceptCount ?? 0) + (selectedClass.veryWeakConceptCount ?? 0)} />
              </div>
            </section>

            {section === 'worksheets' ? <ClassWorksheetPanel classId={selectedClass.id} gradeLevel={selectedClassDetails?.gradeLevel} /> : null}
            {section === 'homework' ? <ClassAssignmentPanel classId={selectedClass.id} /> : null}
            {section === 'students' ? <ClassStudentList classId={selectedClass.id} classRoom={selectedClassDetails ?? selectedClass} /> : null}
            {section === 'announcements' ? <ClassAnnouncementPanel classId={selectedClass.id} /> : null}
            {section === 'lesson-plans' ? <LessonPlanPanel classId={selectedClass.id} gradeLevel={selectedClassDetails?.gradeLevel} /> : null}
          </>
        ) : (
          <section className="teacher-panel teacher-empty">Select a class to continue.</section>
        )}
      </section>
    </div>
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

function MetricSurface({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: number }) {
  return (
    <div className="teacher-stat">
      <strong>{value}</strong>
      <span><Icon size={13} /> {label}</span>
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
  return trimmed ? trimmed.toUpperCase() : 'TEACHER';
}
