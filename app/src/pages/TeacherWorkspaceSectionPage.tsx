import { useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, BookOpen, ClipboardList, GraduationCap, Megaphone, Search, Send, Sparkles, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell, { type TeacherSectionKey } from '../components/teacher/TeacherShell';
import {
  createClassAnnouncement,
  fetchClassAnnouncements,
  fetchClassAssignments,
  fetchClassKnowledge,
  fetchClassStudents,
  fetchTeacherClasses,
  type ClassAssignment,
  type TeacherClassRow,
} from '../lib/queries';

type SectionProps = {
  section: Exclude<TeacherSectionKey, 'dashboard'>;
};

export default function TeacherWorkspaceSectionPage({ section }: SectionProps) {
  const classes = useQuery({ queryKey: ['teacher-classes'], queryFn: fetchTeacherClasses });

  if (classes.error) {
    return (
      <TeacherShell section={section}>
        <TeacherErrorState error={classes.error} title="Teacher workspace could not load" action={{ label: 'Try again', onClick: () => void classes.refetch() }} />
      </TeacherShell>
    );
  }

  if (classes.data && !classes.data.length) {
    return (
      <TeacherShell section={section}>
        <div className="teacher-stack teacher-page-stack">
          <PageHeader title={sectionLabel(section)} body="Create your first class from the dashboard to unlock the rest of the teacher workspace." />
          <section className="teacher-panel teacher-stack">
            <div className="teacher-empty">
              This section becomes useful as soon as your first class is live.
            </div>
            <Link className="teacher-button" to="/app/teacher">Go to dashboard</Link>
          </section>
        </div>
      </TeacherShell>
    );
  }

  return (
    <TeacherShell section={section}>
      {!classes.data ? <div className="teacher-empty teacher-panel">Loading workspace...</div> : null}
      {classes.data ? (
        <>
          {section === 'classes' ? <ClassesWorkspace classes={classes.data} /> : null}
          {section === 'worksheets' ? <WorksheetsWorkspace classes={classes.data} /> : null}
          {section === 'homework' ? <HomeworkWorkspace classes={classes.data} /> : null}
          {section === 'students' ? <StudentsWorkspace classes={classes.data} /> : null}
          {section === 'announcements' ? <AnnouncementsWorkspace classes={classes.data} /> : null}
          {section === 'lesson-plans' ? <LessonPlansWorkspace classes={classes.data} /> : null}
        </>
      ) : null}
    </TeacherShell>
  );
}

function ClassesWorkspace({ classes }: { classes: TeacherClassRow[] }) {
  const totalStudents = classes.reduce((sum, item) => sum + item.studentCount, 0);
  const totalAssignments = classes.reduce((sum, item) => sum + item.assignmentCount, 0);
  const pending = classes.reduce((sum, item) => sum + (item.pendingSubmissionsCount ?? 0), 0);
  const liveCodes = classes.filter((item) => item.joinCodeEnabled && item.joinCode).length;

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader
        title="Classes"
        body="Your active classrooms, join codes, and workload at a glance."
      />
      <MetricStrip
        items={[
          { label: 'Active Classes', value: classes.length, tone: 'primary' },
          { label: 'Students', value: totalStudents, tone: 'neutral' },
          { label: 'Homework Items', value: totalAssignments, tone: 'neutral' },
          { label: 'Live Join Codes', value: liveCodes, tone: 'success' },
          { label: 'Pending Review', value: pending, tone: pending ? 'warning' : 'neutral' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Class roster</h2>
              <p className="teacher-muted">Open a class to manage homework, students, and announcements.</p>
            </div>
          </div>
          <div className="teacher-class-grid">
            {classes.map((classRoom) => (
              <article className="teacher-class-card" key={classRoom.id}>
                <div className="teacher-class-card__head">
                  <div className="teacher-stack" style={{ gap: 8 }}>
                    <h3>{classRoom.name}</h3>
                    <div className="teacher-meta">
                      <span className="teacher-chip">{formatGradeLabel(classRoom.gradeLevel)}</span>
                      <span className="teacher-chip">{classRoom.subject}</span>
                      {classRoom.section ? <span className="teacher-chip">Section {classRoom.section}</span> : null}
                    </div>
                  </div>
                  <span className={`teacher-status-pill ${classRoom.joinCodeEnabled ? 'success' : 'muted'}`}>
                    {classRoom.joinCodeEnabled ? 'Join code live' : 'Join code paused'}
                  </span>
                </div>
                <div className="teacher-inline-stats">
                  <CompactStat label="Students" value={classRoom.studentCount} />
                  <CompactStat label="Homework" value={classRoom.assignmentCount} />
                  <CompactStat label="Pending" value={classRoom.pendingSubmissionsCount ?? 0} accent={classRoom.pendingSubmissionsCount ? 'warning' : 'success'} />
                </div>
                <div className="teacher-inline-summary">
                  <span>{classRoom.joinCode ?? 'Code pending'}</span>
                  <span>Updated {formatShortDate(classRoom.updatedAt)}</span>
                </div>
                <div className="teacher-card-actions">
                  <Link className="teacher-button" to={`/app/teacher/classes/${classRoom.id}`}>
                    Open class <ArrowRight size={16} />
                  </Link>
                  <Link className="teacher-button secondary" to={`/app/teacher/classes/${classRoom.id}?tab=students`}>
                    Students
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
        <aside className="teacher-stack">
          <section className="teacher-panel teacher-stack">
            <h2>Attention queue</h2>
            {classes.filter((item) => (item.pendingSubmissionsCount ?? 0) > 0).slice(0, 6).map((classRoom) => (
              <div className="teacher-feed-item" key={classRoom.id}>
                <div className="teacher-feed-item__icon warning"><AlertTriangle size={16} /></div>
                <div className="teacher-stack" style={{ gap: 4 }}>
                  <strong>{classRoom.name}</strong>
                  <div className="teacher-muted">{classRoom.pendingSubmissionsCount} submissions waiting for review.</div>
                </div>
              </div>
            ))}
            {!classes.some((item) => (item.pendingSubmissionsCount ?? 0) > 0) ? (
              <div className="teacher-empty">No class is waiting for review right now.</div>
            ) : null}
          </section>
          <section className="teacher-panel teacher-stack">
            <h2>Quick routes</h2>
            <Link className="teacher-plain-link" to="/app/teacher/homework">Open Homework Tracker</Link>
            <Link className="teacher-plain-link" to="/app/teacher/students">Open Student Roster</Link>
            <Link className="teacher-plain-link" to="/app/teacher/announcements">Open Announcements</Link>
          </section>
        </aside>
      </div>
    </div>
  );
}

function HomeworkWorkspace({ classes }: { classes: TeacherClassRow[] }) {
  const assignmentQueries = useQueries({
    queries: classes.map((classRoom) => ({
      queryKey: ['class-assignments', classRoom.id],
      queryFn: () => fetchClassAssignments(classRoom.id),
    })),
  });

  const error = assignmentQueries.find((query) => query.error)?.error;
  if (error) {
    return <TeacherErrorState error={error} title="Homework tracker could not load" />;
  }

  const groups = classes.map((classRoom, index) => ({
    classRoom,
    assignments: assignmentQueries[index]?.data ?? [],
  }));

  const totalAssignments = groups.reduce((sum, group) => sum + group.assignments.length, 0);
  const draftCount = groups.reduce((sum, group) => sum + group.assignments.filter((item) => item.status === 'DRAFT').length, 0);
  const publishedCount = groups.reduce((sum, group) => sum + group.assignments.filter((item) => item.status === 'PUBLISHED').length, 0);
  const closedCount = groups.reduce((sum, group) => sum + group.assignments.filter((item) => item.status === 'CLOSED').length, 0);
  const pending = classes.reduce((sum, item) => sum + (item.pendingSubmissionsCount ?? 0), 0);
  const requiresAction = draftCount + classes.filter((item) => (item.pendingSubmissionsCount ?? 0) > 0).length;
  const liveRate = totalAssignments ? Math.round((publishedCount / totalAssignments) * 100) : 0;
  const feed = buildHomeworkFeed(groups);

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader
        title="Homework Tracker"
        body="Review class-by-class assignments, draft backlog, and the next submission queues."
      />
      <MetricStrip
        items={[
          { label: 'Pending Submissions', value: pending, tone: pending ? 'warning' : 'neutral' },
          { label: 'Requires Action', value: requiresAction, tone: requiresAction ? 'warning' : 'neutral' },
          { label: 'Live Homework', value: publishedCount, tone: 'primary' },
          { label: 'Submission Readiness', value: `${liveRate}%`, tone: liveRate >= 60 ? 'success' : 'neutral' },
          { label: 'Drafts', value: draftCount, tone: draftCount ? 'warning' : 'neutral' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-stack">
          {groups.map(({ classRoom, assignments }) => (
            <section className="teacher-panel teacher-stack" key={classRoom.id}>
              <div className="teacher-section-head">
                <div>
                  <h2>{classRoom.name}</h2>
                  <p className="teacher-muted">
                    {classRoom.studentCount} students · {classRoom.pendingSubmissionsCount ?? 0} pending review · {assignments.length} homework items
                  </p>
                </div>
                <Link className="teacher-button secondary" to={`/app/teacher/classes/${classRoom.id}?tab=homework`}>
                  Open class
                </Link>
              </div>
              {assignments.length ? (
                <div className="teacher-assignment-grid">
                  {assignments.map((assignment) => (
                    <AssignmentSummaryCard key={assignment.id} assignment={assignment} classRoom={classRoom} />
                  ))}
                </div>
              ) : (
                <div className="teacher-empty">No homework has been drafted for this class yet.</div>
              )}
            </section>
          ))}
        </section>
        <aside className="teacher-stack">
          <section className="teacher-panel teacher-stack">
            <h2>Recent activity</h2>
            {feed.length ? feed.map((item) => (
              <div className="teacher-feed-item" key={`${item.classId}-${item.title}-${item.body}`}>
                <div className={`teacher-feed-item__icon ${item.tone}`}>
                  {item.tone === 'warning' ? <AlertTriangle size={16} /> : item.tone === 'success' ? <Send size={16} /> : <ClipboardList size={16} />}
                </div>
                <div className="teacher-stack" style={{ gap: 4 }}>
                  <strong>{item.title}</strong>
                  <div className="teacher-muted">{item.body}</div>
                </div>
              </div>
            )) : <div className="teacher-empty">Homework activity will appear once classes start publishing work.</div>}
          </section>
          <section className="teacher-panel teacher-stack">
            <h2>Status mix</h2>
            <div className="teacher-inline-stats">
              <CompactStat label="Draft" value={draftCount} accent="warning" />
              <CompactStat label="Published" value={publishedCount} accent="success" />
              <CompactStat label="Closed" value={closedCount} accent="neutral" />
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function StudentsWorkspace({ classes }: { classes: TeacherClassRow[] }) {
  const [query, setQuery] = useState('');
  const studentQueries = useQueries({
    queries: classes.map((classRoom) => ({
      queryKey: ['class-students', classRoom.id],
      queryFn: () => fetchClassStudents(classRoom.id),
    })),
  });

  const error = studentQueries.find((item) => item.error)?.error;
  if (error) {
    return <TeacherErrorState error={error} title="Student roster could not load" />;
  }

  const rows = classes.flatMap((classRoom, index) =>
    (studentQueries[index]?.data ?? []).map((student) => ({
      classRoom,
      student,
    })),
  );

  const filtered = rows.filter(({ classRoom, student }) =>
    `${student.name} ${student.email} ${classRoom.name}`.toLowerCase().includes(query.toLowerCase()),
  );
  const uniqueStudentCount = new Set(rows.map((item) => item.student.id)).size;

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader
        title="Students"
        body="Search by student, open analytics from the right class, and keep track of who belongs where."
      />
      <MetricStrip
        items={[
          { label: 'Unique Students', value: uniqueStudentCount, tone: 'primary' },
          { label: 'Enrollments', value: rows.length, tone: 'neutral' },
          { label: 'Classes', value: classes.length, tone: 'neutral' },
          { label: 'Review Queue', value: classes.reduce((sum, item) => sum + (item.pendingSubmissionsCount ?? 0), 0), tone: 'warning' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Student roster</h2>
              <p className="teacher-muted">One row per class enrollment so you can jump straight into the right analytics view.</p>
            </div>
            <label className="teacher-toolbar-search">
              <Search size={16} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter by student or class" />
            </label>
          </div>
          {filtered.length ? (
            <div className="teacher-roster-grid">
              {filtered.map(({ classRoom, student }) => (
                <Link className="teacher-student-card" key={`${classRoom.id}-${student.id}`} to={`/app/teacher/classes/${classRoom.id}/students/${student.id}`}>
                  <div className="teacher-student-card__head">
                    <div className="teacher-avatar teacher-avatar--large">{student.name.slice(0, 1).toUpperCase()}</div>
                    <div className="teacher-stack" style={{ gap: 4 }}>
                      <strong>{student.name}</strong>
                      <div className="teacher-muted teacher-text-break">{student.email}</div>
                    </div>
                  </div>
                  <div className="teacher-meta">
                    <span className="teacher-chip">{classRoom.name}</span>
                    <span className="teacher-chip">{formatGradeLabel(student.gradeLevel)}</span>
                  </div>
                  <div className="teacher-inline-summary">
                    <span>{classRoom.subject}</span>
                    <span>Open analytics</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="teacher-empty">No students match this search yet.</div>
          )}
        </section>
        <aside className="teacher-stack">
          <section className="teacher-panel teacher-stack">
            <h2>Classes by size</h2>
            {classes.map((classRoom) => (
              <div className="teacher-feed-item" key={classRoom.id}>
                <div className="teacher-feed-item__icon neutral"><Users size={16} /></div>
                <div className="teacher-stack" style={{ gap: 4 }}>
                  <strong>{classRoom.name}</strong>
                  <div className="teacher-muted">{classRoom.studentCount} students enrolled</div>
                </div>
              </div>
            ))}
          </section>
          <section className="teacher-panel teacher-stack">
            <h2>Quick routes</h2>
            {classes.slice(0, 6).map((classRoom) => (
              <Link className="teacher-plain-link" key={classRoom.id} to={`/app/teacher/classes/${classRoom.id}?tab=students`}>
                {classRoom.name}
              </Link>
            ))}
          </section>
        </aside>
      </div>
    </div>
  );
}

function AnnouncementsWorkspace({ classes }: { classes: TeacherClassRow[] }) {
  const qc = useQueryClient();
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const announcementQueries = useQueries({
    queries: classes.map((classRoom) => ({
      queryKey: ['class-announcements', classRoom.id],
      queryFn: () => fetchClassAnnouncements(classRoom.id),
    })),
  });
  const create = useMutation({
    mutationFn: () => createClassAnnouncement(classId, { title, body }),
    onSuccess: async () => {
      setTitle('');
      setBody('');
      await qc.invalidateQueries({ queryKey: ['class-announcements', classId] });
    },
  });

  const error = announcementQueries.find((item) => item.error)?.error;
  if (error) {
    return <TeacherErrorState error={error} title="Announcements could not load" />;
  }

  const groups = classes.map((classRoom, index) => ({
    classRoom,
    announcements: announcementQueries[index]?.data ?? [],
  }));
  const flattened = groups.flatMap(({ classRoom, announcements }) =>
    announcements.map((item) => ({ ...item, classRoom })),
  ).sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
  const pinnedCount = flattened.filter((item) => item.pinned).length;

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader
        title="Announcements"
        body="Keep class communication tight and visible. Publish from here or jump into a class thread."
      />
      <MetricStrip
        items={[
          { label: 'Updates Sent', value: flattened.length, tone: 'primary' },
          { label: 'Pinned', value: pinnedCount, tone: 'success' },
          { label: 'Classes Posting', value: groups.filter((item) => item.announcements.length).length, tone: 'neutral' },
          { label: 'Classes Silent', value: groups.filter((item) => !item.announcements.length).length, tone: 'warning' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Recent announcements</h2>
              <p className="teacher-muted">Pinned updates stay visible first. Use class pages when you want the full thread.</p>
            </div>
          </div>
          {flattened.length ? (
            <div className="teacher-stack">
              {flattened.map((item) => (
                <article className="teacher-feed-card" key={item.id}>
                  <div className="teacher-feed-card__head">
                    <div className="teacher-stack" style={{ gap: 4 }}>
                      <strong>{item.title}</strong>
                      <div className="teacher-muted">{item.classRoom.name}</div>
                    </div>
                    {item.pinned ? <span className="teacher-status-pill success">Pinned</span> : null}
                  </div>
                  <p className="teacher-feed-card__body">{item.body}</p>
                  <div className="teacher-inline-summary">
                    <span>{formatShortDate(item.publishedAt)}</span>
                    <Link className="teacher-plain-link" to={`/app/teacher/classes/${item.classId}?tab=announcements`}>Open class</Link>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="teacher-empty">No announcements have been posted yet.</div>
          )}
        </section>
        <aside className="teacher-stack">
          <section className="teacher-panel teacher-stack">
            <h2>Post update</h2>
            <form className="teacher-form" onSubmit={(event) => {
              event.preventDefault();
              if (classId && title.trim() && body.trim()) create.mutate();
            }}>
              <select value={classId} onChange={(event) => setClassId(event.target.value)}>
                {classes.map((classRoom) => (
                  <option key={classRoom.id} value={classRoom.id}>{classRoom.name}</option>
                ))}
              </select>
              <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Announcement title" />
              <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Message for the class" />
              <button className="teacher-button" type="submit" disabled={create.isPending}>
                <Megaphone size={16} /> Publish
              </button>
            </form>
            {create.error ? <TeacherErrorState error={create.error} title="Could not publish announcement" /> : null}
          </section>
          <section className="teacher-panel teacher-stack">
            <h2>Class threads</h2>
            {groups.map(({ classRoom, announcements }) => (
              <Link className="teacher-plain-link" key={classRoom.id} to={`/app/teacher/classes/${classRoom.id}?tab=announcements`}>
                {classRoom.name} <span>{announcements.length}</span>
              </Link>
            ))}
          </section>
        </aside>
      </div>
    </div>
  );
}

function WorksheetsWorkspace({ classes }: { classes: TeacherClassRow[] }) {
  const knowledgeQueries = useQueries({
    queries: classes.map((classRoom) => ({
      queryKey: ['class-knowledge', classRoom.id],
      queryFn: () => fetchClassKnowledge(classRoom.id),
    })),
  });

  const error = knowledgeQueries.find((item) => item.error)?.error;
  if (error) {
    return <TeacherErrorState error={error} title="Worksheet workspace could not load" />;
  }

  const groups = classes.map((classRoom, index) => ({
    classRoom,
    notes: knowledgeQueries[index]?.data ?? [],
  }));
  const allNotes = groups.flatMap((item) => item.notes);

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader
        title="Worksheets"
        body="This release uses class knowledge and homework drafting as the worksheet workflow. Start from source notes, then publish into homework."
      />
      <MetricStrip
        items={[
          { label: 'Classes Ready', value: classes.length, tone: 'primary' },
          { label: 'Teacher Notes', value: allNotes.length, tone: 'neutral' },
          { label: 'NCERT-linked Classes', value: groups.filter((item) => item.notes.some((note) => note.kind !== 'TEACHER_NOTE')).length, tone: 'success' },
          { label: 'Homework Targets', value: classes.reduce((sum, item) => sum + item.assignmentCount, 0), tone: 'neutral' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Worksheet launchpad</h2>
              <p className="teacher-muted">Open a class, add source notes, then move into homework to publish the actual worksheet set.</p>
            </div>
          </div>
          <div className="teacher-class-grid">
            {groups.map(({ classRoom, notes }) => (
              <article className="teacher-class-card" key={classRoom.id}>
                <div className="teacher-class-card__head">
                  <div className="teacher-stack" style={{ gap: 8 }}>
                    <h3>{classRoom.name}</h3>
                    <div className="teacher-muted">{notes.length} reference items saved</div>
                  </div>
                  <Sparkles size={18} color="var(--teacher-primary)" />
                </div>
                <div className="teacher-inline-stats">
                  <CompactStat label="Students" value={classRoom.studentCount} />
                  <CompactStat label="Homework" value={classRoom.assignmentCount} />
                  <CompactStat label="Sources" value={notes.length} accent={notes.length ? 'success' : 'neutral'} />
                </div>
                <div className="teacher-card-actions">
                  <Link className="teacher-button" to={`/app/teacher/classes/${classRoom.id}?tab=knowledge`}>
                    Knowledge
                  </Link>
                  <Link className="teacher-button secondary" to={`/app/teacher/classes/${classRoom.id}?tab=homework`}>
                    Draft homework
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
        <aside className="teacher-stack">
          <section className="teacher-panel teacher-stack">
            <h2>Recent source notes</h2>
            {allNotes.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 8).map((item) => (
              <div className="teacher-feed-item" key={item.id}>
                <div className="teacher-feed-item__icon neutral"><BookOpen size={16} /></div>
                <div className="teacher-stack" style={{ gap: 4 }}>
                  <strong>{item.title}</strong>
                  <div className="teacher-muted">{item.topic ?? item.chapter ?? item.kind}</div>
                </div>
              </div>
            ))}
            {!allNotes.length ? <div className="teacher-empty">No class notes saved yet.</div> : null}
          </section>
        </aside>
      </div>
    </div>
  );
}

function LessonPlansWorkspace({ classes }: { classes: TeacherClassRow[] }) {
  const assignmentQueries = useQueries({
    queries: classes.map((classRoom) => ({
      queryKey: ['class-assignments', classRoom.id],
      queryFn: () => fetchClassAssignments(classRoom.id),
    })),
  });

  const error = assignmentQueries.find((item) => item.error)?.error;
  if (error) {
    return <TeacherErrorState error={error} title="Lesson planning view could not load" />;
  }

  const groups = classes.map((classRoom, index) => ({
    classRoom,
    assignments: assignmentQueries[index]?.data ?? [],
  }));

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader
        title="Lesson Plans"
        body="Use class signals to decide what needs reteaching next. This release keeps planning tightly connected to homework, announcements, and student signals."
      />
      <MetricStrip
        items={[
          { label: 'Classes To Plan', value: classes.length, tone: 'primary' },
          { label: 'Review Queues', value: classes.filter((item) => (item.pendingSubmissionsCount ?? 0) > 0).length, tone: 'warning' },
          { label: 'Published Homework', value: groups.reduce((sum, group) => sum + group.assignments.filter((item) => item.status === 'PUBLISHED').length, 0), tone: 'success' },
          { label: 'Students Impacted', value: classes.reduce((sum, item) => sum + item.studentCount, 0), tone: 'neutral' },
        ]}
      />
      <section className="teacher-panel teacher-stack">
        <h2>Planning cues by class</h2>
        <div className="teacher-class-grid">
          {groups.map(({ classRoom, assignments }) => {
            const draftCount = assignments.filter((item) => item.status === 'DRAFT').length;
            const publishedCount = assignments.filter((item) => item.status === 'PUBLISHED').length;
            const focus = classRoom.pendingSubmissionsCount
              ? `${classRoom.pendingSubmissionsCount} submissions are waiting for review.`
              : publishedCount
                ? `${publishedCount} live homework items can feed tomorrow's recap.`
                : 'Start with a knowledge note or a fresh homework draft.';
            return (
              <article className="teacher-class-card" key={classRoom.id}>
                <div className="teacher-class-card__head">
                  <div className="teacher-stack" style={{ gap: 8 }}>
                    <h3>{classRoom.name}</h3>
                    <p className="teacher-muted">{focus}</p>
                  </div>
                  <GraduationCap size={18} color="var(--teacher-primary)" />
                </div>
                <div className="teacher-inline-stats">
                  <CompactStat label="Students" value={classRoom.studentCount} />
                  <CompactStat label="Drafts" value={draftCount} accent={draftCount ? 'warning' : 'neutral'} />
                  <CompactStat label="Live" value={publishedCount} accent={publishedCount ? 'success' : 'neutral'} />
                </div>
                <div className="teacher-card-actions">
                  <Link className="teacher-button" to={`/app/teacher/classes/${classRoom.id}?tab=students`}>
                    Student signals
                  </Link>
                  <Link className="teacher-button secondary" to={`/app/teacher/classes/${classRoom.id}?tab=announcements`}>
                    Announcements
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function PageHeader({ title, body }: { title: string; body: string }) {
  return (
    <div className="teacher-page-head">
      <div>
        <h1>{title}</h1>
        <p className="teacher-muted">{body}</p>
      </div>
    </div>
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

function CompactStat({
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

function AssignmentSummaryCard({
  assignment,
  classRoom,
}: {
  assignment: ClassAssignment;
  classRoom: TeacherClassRow;
}) {
  const summary = assignment.status === 'DRAFT'
    ? 'Draft is ready for final edits and publish.'
    : assignment.status === 'PUBLISHED'
      ? `${classRoom.pendingSubmissionsCount ?? 0} submissions currently waiting in the class queue.`
      : 'Closed assignment kept for history and follow-up.';

  return (
    <article className="teacher-assignment-card">
      <div className="teacher-assignment-card__head">
        <div className="teacher-stack" style={{ gap: 6 }}>
          <strong>{assignment.title}</strong>
          <div className="teacher-inline-summary">
            <span>{assignment.totalMarks ?? 0} marks</span>
            <span>{assignment.dueAt ? `Due ${formatShortDate(assignment.dueAt)}` : 'No due date'}</span>
          </div>
        </div>
        <span className={`teacher-status-pill ${statusTone(assignment.status)}`}>{assignment.status}</span>
      </div>
      <p className="teacher-card-copy">{summary}</p>
      <div className="teacher-inline-stats">
        <CompactStat label="Class queue" value={classRoom.pendingSubmissionsCount ?? 0} accent={classRoom.pendingSubmissionsCount ? 'warning' : 'success'} />
        <CompactStat label="Students" value={classRoom.studentCount} />
        <CompactStat label="Homework" value={classRoom.assignmentCount} />
      </div>
      <div className="teacher-card-actions">
        <Link className="teacher-button secondary" to={`/app/teacher/classes/${classRoom.id}?tab=homework`}>
          Manage
        </Link>
        <Link className="teacher-button ghost" to={`/app/teacher/classes/${classRoom.id}?tab=students`}>
          Students
        </Link>
      </div>
    </article>
  );
}

function buildHomeworkFeed(groups: Array<{ classRoom: TeacherClassRow; assignments: ClassAssignment[] }>) {
  return groups.flatMap(({ classRoom, assignments }) => {
    const items = [];
    if (classRoom.pendingSubmissionsCount) {
      items.push({
        classId: classRoom.id,
        tone: 'warning' as const,
        title: `${classRoom.name} review queue`,
        body: `${classRoom.pendingSubmissionsCount} submission${classRoom.pendingSubmissionsCount === 1 ? '' : 's'} need attention.`,
        sortValue: classRoom.pendingSubmissionsCount,
      });
    }
    assignments.filter((assignment) => assignment.status === 'DRAFT').slice(0, 2).forEach((assignment) => {
      items.push({
        classId: classRoom.id,
        tone: 'neutral' as const,
        title: `${assignment.title}`,
        body: `Draft saved for ${classRoom.name}.`,
        sortValue: assignment.publishedAt ? new Date(assignment.publishedAt).getTime() : Date.now() - 1,
      });
    });
    assignments.filter((assignment) => assignment.status === 'PUBLISHED').slice(0, 2).forEach((assignment) => {
      items.push({
        classId: classRoom.id,
        tone: 'success' as const,
        title: `${assignment.title}`,
        body: assignment.dueAt ? `Live in ${classRoom.name} until ${formatShortDate(assignment.dueAt)}.` : `Live in ${classRoom.name}.`,
        sortValue: assignment.dueAt ? new Date(assignment.dueAt).getTime() : Date.now(),
      });
    });
    return items;
  }).sort((a, b) => b.sortValue - a.sortValue).slice(0, 10);
}

function statusTone(status: string) {
  if (status === 'PUBLISHED') return 'success';
  if (status === 'DRAFT') return 'warning';
  return 'muted';
}

function formatGradeLabel(value: string | null | undefined) {
  return value ? value.replace('CLASS_', 'Class ') : 'Mixed grade';
}

function formatShortDate(value: string) {
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function sectionLabel(section: SectionProps['section']) {
  if (section === 'lesson-plans') return 'Lesson Plans';
  return section[0].toUpperCase() + section.slice(1);
}
