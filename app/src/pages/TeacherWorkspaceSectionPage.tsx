import { useState } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BookOpen, ClipboardList, GraduationCap, Megaphone, Search, Send, Sparkles, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell, { type TeacherSectionKey } from '../components/teacher/TeacherShell';
import {
  createClassAnnouncement,
  createClassTextKnowledge,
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

type HomeworkFilter = 'ALL' | 'DRAFT' | 'PUBLISHED' | 'CLOSED' | 'REVIEW';
type WorksheetMode = 'generate' | 'paste' | 'drafts';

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
          <PageHeader title={sectionLabel(section)} caption="Create a class first." />
          <section className="teacher-panel teacher-stack">
            <div className="teacher-empty teacher-empty--left">
              This section unlocks after the first class is live.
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
  const attentionRows = classes
    .filter((item) => (item.pendingSubmissionsCount ?? 0) > 0)
    .sort((left, right) => (right.pendingSubmissionsCount ?? 0) - (left.pendingSubmissionsCount ?? 0))
    .slice(0, 6);

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader title="Classes" caption="Roster, join codes, and workload." />
      <MetricStrip
        items={[
          { label: 'Classes', value: classes.length, tone: 'primary' },
          { label: 'Students', value: totalStudents, tone: 'neutral' },
          { label: 'Homework', value: totalAssignments, tone: 'neutral' },
          { label: 'Live codes', value: liveCodes, tone: liveCodes ? 'success' : 'neutral' },
          { label: 'Pending', value: pending, tone: pending ? 'warning' : 'neutral' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Class roster</h2>
            </div>
          </div>
          <div className="teacher-table-wrap">
            <table className="teacher-table">
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Section</th>
                  <th>Students</th>
                  <th>Homework</th>
                  <th>Pending</th>
                  <th>Join code</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {classes.map((classRoom) => (
                  <tr key={classRoom.id}>
                    <td>
                      <div className="teacher-table__title">{classRoom.name}</div>
                      <div className="teacher-table__meta">{formatGradeLabel(classRoom.gradeLevel)} • {classRoom.subject}</div>
                    </td>
                    <td>{classRoom.section ?? '—'}</td>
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
                        <Link className="teacher-link-inline" to={`/app/teacher/classes/${classRoom.id}?tab=students`}>
                          Students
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
          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>Attention queue</h2>
              </div>
            </div>
            {attentionRows.length ? attentionRows.map((classRoom) => (
              <div className="teacher-feed-item" key={classRoom.id}>
                <div className="teacher-feed-item__icon warning"><AlertTriangle size={16} /></div>
                <div className="teacher-stack" style={{ gap: 2 }}>
                  <strong className="teacher-truncate">{classRoom.name}</strong>
                  <div className="teacher-muted">{classRoom.pendingSubmissionsCount} waiting</div>
                </div>
              </div>
            )) : <div className="teacher-empty">No classes are waiting for review.</div>}
          </section>
          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>Quick routes</h2>
              </div>
            </div>
            <Link className="teacher-plain-link" to="/app/teacher/homework">Homework tracker</Link>
            <Link className="teacher-plain-link" to="/app/teacher/students">Student roster</Link>
            <Link className="teacher-plain-link" to="/app/teacher/announcements">Announcements</Link>
          </section>
        </aside>
      </div>
    </div>
  );
}

function HomeworkWorkspace({ classes }: { classes: TeacherClassRow[] }) {
  const [filter, setFilter] = useState<HomeworkFilter>('ALL');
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

  const grouped = classes.map((classRoom, index) => ({
    classRoom,
    assignments: assignmentQueries[index]?.data ?? [],
  }));
  const rows = grouped.flatMap(({ classRoom, assignments }) =>
    assignments.map((assignment) => ({
      classRoom,
      assignment,
      pending: assignment.status === 'PUBLISHED' ? classRoom.pendingSubmissionsCount ?? 0 : 0,
    })),
  );

  const visibleRows = rows.filter((row) => {
    if (filter === 'ALL') return true;
    if (filter === 'REVIEW') return row.pending > 0;
    return row.assignment.status === filter;
  });

  const totalAssignments = rows.length;
  const draftCount = rows.filter((item) => item.assignment.status === 'DRAFT').length;
  const publishedCount = rows.filter((item) => item.assignment.status === 'PUBLISHED').length;
  const closedCount = rows.filter((item) => item.assignment.status === 'CLOSED').length;
  const pending = classes.reduce((sum, item) => sum + (item.pendingSubmissionsCount ?? 0), 0);
  const liveRate = totalAssignments ? Math.round((publishedCount / totalAssignments) * 100) : 0;
  const feed = buildHomeworkFeed(grouped);

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader title="Homework Tracker" caption="Drafts, live work, and review load." />
      <MetricStrip
        items={[
          { label: 'Pending', value: pending, tone: pending ? 'warning' : 'neutral' },
          { label: 'Needs action', value: draftCount + classes.filter((item) => (item.pendingSubmissionsCount ?? 0) > 0).length, tone: 'warning' },
          { label: 'Live', value: publishedCount, tone: 'primary' },
          { label: 'Readiness', value: `${liveRate}%`, tone: liveRate >= 60 ? 'success' : 'neutral' },
          { label: 'Drafts', value: draftCount, tone: draftCount ? 'warning' : 'neutral' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Assignments</h2>
            </div>
            <div className="teacher-segmented">
              {([
                ['ALL', 'All'],
                ['DRAFT', 'Draft'],
                ['PUBLISHED', 'Live'],
                ['CLOSED', 'Closed'],
                ['REVIEW', 'Needs review'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  className={filter === value ? 'active' : ''}
                  onClick={() => setFilter(value)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="teacher-table-wrap">
            <table className="teacher-table">
              <thead>
                <tr>
                  <th>Assignment</th>
                  <th>Class</th>
                  <th>Status</th>
                  <th>Due</th>
                  <th>Students</th>
                  <th>Pending</th>
                  <th>Published</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map(({ classRoom, assignment, pending: queue }) => (
                  <tr key={assignment.id}>
                    <td>
                      <div className="teacher-table__title">{assignment.title}</div>
                      <div className="teacher-table__meta">{assignment.totalMarks ?? 0} marks</div>
                    </td>
                    <td>
                      <div className="teacher-truncate">{classRoom.name}</div>
                    </td>
                    <td>
                      <span className={`teacher-status-pill ${statusTone(assignment.status)}`}>
                        {shortAssignmentStatus(assignment.status)}
                      </span>
                    </td>
                    <td>{assignment.dueAt ? formatShortDate(assignment.dueAt) : '—'}</td>
                    <td>{classRoom.studentCount}</td>
                    <td>{queue}</td>
                    <td>{assignment.publishedAt ? formatShortDate(assignment.publishedAt) : '—'}</td>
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
          {!visibleRows.length ? <div className="teacher-empty">No assignments match this filter.</div> : null}
        </section>

        <aside className="teacher-stack">
          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>Recent activity</h2>
              </div>
            </div>
            {feed.length ? feed.map((item) => (
              <div className="teacher-feed-item" key={`${item.classId}-${item.title}-${item.body}`}>
                <div className={`teacher-feed-item__icon ${item.tone}`}>
                  {item.tone === 'warning' ? <AlertTriangle size={16} /> : item.tone === 'success' ? <Send size={16} /> : <ClipboardList size={16} />}
                </div>
                <div className="teacher-stack" style={{ gap: 2 }}>
                  <strong className="teacher-truncate">{item.title}</strong>
                  <div className="teacher-muted teacher-wrap">{item.body}</div>
                </div>
              </div>
            )) : <div className="teacher-empty">Homework activity will appear here.</div>}
          </section>
          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>Status mix</h2>
              </div>
            </div>
            <div className="teacher-inline-stats">
              <CompactStat label="Draft" value={draftCount} accent="warning" />
              <CompactStat label="Live" value={publishedCount} accent="success" />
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
      <PageHeader title="Students" caption="Roster and analytics entry points." />
      <MetricStrip
        items={[
          { label: 'Unique students', value: uniqueStudentCount, tone: 'primary' },
          { label: 'Enrollments', value: rows.length, tone: 'neutral' },
          { label: 'Classes', value: classes.length, tone: 'neutral' },
          { label: 'Review queue', value: classes.reduce((sum, item) => sum + (item.pendingSubmissionsCount ?? 0), 0), tone: 'warning' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Student roster</h2>
            </div>
            <label className="teacher-toolbar-search">
              <Search size={16} />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search student or class" />
            </label>
          </div>
          <div className="teacher-table-wrap">
            <table className="teacher-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Class</th>
                  <th>Grade</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(({ classRoom, student }) => (
                  <tr key={`${classRoom.id}-${student.id}`}>
                    <td>
                      <div className="teacher-table__title">{student.name}</div>
                    </td>
                    <td>
                      <div className="teacher-truncate">{student.email}</div>
                    </td>
                    <td>
                      <div className="teacher-truncate">{classRoom.name}</div>
                    </td>
                    <td>{formatGradeLabel(student.gradeLevel)}</td>
                    <td>
                      <div className="teacher-table__actions">
                        <Link className="teacher-link-inline" to={`/app/teacher/classes/${classRoom.id}/students/${student.id}`}>
                          Open analytics
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!filtered.length ? <div className="teacher-empty">No students match this search.</div> : null}
        </section>

        <aside className="teacher-stack">
          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>Classes by size</h2>
              </div>
            </div>
            {classes.map((classRoom) => (
              <div className="teacher-feed-item" key={classRoom.id}>
                <div className="teacher-feed-item__icon neutral"><Users size={16} /></div>
                <div className="teacher-stack" style={{ gap: 2 }}>
                  <strong className="teacher-truncate">{classRoom.name}</strong>
                  <div className="teacher-muted">{classRoom.studentCount} students</div>
                </div>
              </div>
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
  const flattened = groups
    .flatMap(({ classRoom, announcements }) => announcements.map((item) => ({ ...item, classRoom })))
    .sort((left, right) => new Date(right.publishedAt).getTime() - new Date(left.publishedAt).getTime());

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader title="Announcements" caption="Class updates and reminders." />
      <MetricStrip
        items={[
          { label: 'Updates', value: flattened.length, tone: 'primary' },
          { label: 'Pinned', value: flattened.filter((item) => item.pinned).length, tone: 'success' },
          { label: 'Classes posting', value: groups.filter((item) => item.announcements.length).length, tone: 'neutral' },
          { label: 'Silent classes', value: groups.filter((item) => !item.announcements.length).length, tone: 'warning' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Recent updates</h2>
            </div>
          </div>
          {flattened.length ? (
            <div className="teacher-stack">
              {flattened.map((item) => (
                <article className="teacher-feed-card" key={item.id}>
                  <div className="teacher-feed-card__head">
                    <div className="teacher-stack" style={{ gap: 2 }}>
                      <strong className="teacher-wrap">{item.title}</strong>
                      <div className="teacher-table__meta">{item.classRoom.name} • {formatShortDate(item.publishedAt)}</div>
                    </div>
                    {item.pinned ? <span className="teacher-status-pill success">Pinned</span> : null}
                  </div>
                  <p className="teacher-feed-card__body">{item.body}</p>
                </article>
              ))}
            </div>
          ) : (
            <div className="teacher-empty">No announcements have been posted yet.</div>
          )}
        </section>
        <aside className="teacher-stack">
          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>Post update</h2>
              </div>
            </div>
            <form className="teacher-form" onSubmit={(event) => {
              event.preventDefault();
              if (classId && title.trim() && body.trim()) {
                create.mutate();
              }
            }}>
              <select value={classId} onChange={(event) => setClassId(event.target.value)}>
                {classes.map((classRoom) => (
                  <option key={classRoom.id} value={classRoom.id}>{classRoom.name}</option>
                ))}
              </select>
              <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Title" />
              <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Message" />
              <button className="teacher-button" type="submit" disabled={create.isPending}>
                <Megaphone size={16} /> Publish
              </button>
            </form>
            {create.error ? <TeacherErrorState error={create.error} title="Could not publish announcement" /> : null}
          </section>
        </aside>
      </div>
    </div>
  );
}

function WorksheetsWorkspace({ classes }: { classes: TeacherClassRow[] }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<WorksheetMode>('generate');
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [book, setBook] = useState('NCERT');
  const [chapter, setChapter] = useState('');
  const [exercise, setExercise] = useState('');
  const [questionRefs, setQuestionRefs] = useState('');
  const [textContent, setTextContent] = useState('');
  const knowledgeQueries = useQueries({
    queries: classes.map((classRoom) => ({
      queryKey: ['class-knowledge', classRoom.id],
      queryFn: () => fetchClassKnowledge(classRoom.id),
    })),
  });
  const create = useMutation({
    mutationFn: () => createClassTextKnowledge(classId, {
      title: title.trim() || `${chapter || 'Worksheet'} draft`,
      textContent: [
        `Book: ${book}`,
        chapter ? `Chapter: ${chapter}` : null,
        exercise ? `Exercise: ${exercise}` : null,
        questionRefs ? `Question refs: ${questionRefs}` : null,
        '',
        textContent.trim(),
      ].filter(Boolean).join('\n'),
    }),
    onSuccess: async () => {
      setTitle('');
      setChapter('');
      setExercise('');
      setQuestionRefs('');
      setTextContent('');
      await qc.invalidateQueries({ queryKey: ['class-knowledge', classId] });
    },
  });

  const error = knowledgeQueries.find((item) => item.error)?.error;
  if (error) {
    return <TeacherErrorState error={error} title="Worksheet workspace could not load" />;
  }

  const groups = classes.map((classRoom, index) => ({
    classRoom,
    notes: knowledgeQueries[index]?.data ?? [],
  }));
  const allNotes = groups
    .flatMap(({ classRoom, notes }) => notes.map((note) => ({ ...note, classRoom })))
    .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader title="Worksheets" caption="Generate from book references or save editable source notes." />
      <MetricStrip
        items={[
          { label: 'Classes ready', value: classes.length, tone: 'primary' },
          { label: 'Saved notes', value: allNotes.length, tone: 'neutral' },
          { label: 'NCERT-linked classes', value: groups.filter((item) => item.notes.some((note) => note.kind !== 'TEACHER_NOTE')).length, tone: 'success' },
          { label: 'Homework targets', value: classes.reduce((sum, item) => sum + item.assignmentCount, 0), tone: 'neutral' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Worksheet workspace</h2>
            </div>
            <div className="teacher-segmented">
              {([
                ['generate', 'Generate'],
                ['paste', 'Paste note'],
                ['drafts', 'Drafts'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  className={mode === value ? 'active' : ''}
                  onClick={() => setMode(value)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {mode === 'generate' ? (
            <form className="teacher-form teacher-form-grid" onSubmit={(event) => {
              event.preventDefault();
              if (classId && (title.trim() || chapter.trim() || textContent.trim())) {
                create.mutate();
              }
            }}>
              <select value={classId} onChange={(event) => setClassId(event.target.value)}>
                {classes.map((classRoom) => (
                  <option key={classRoom.id} value={classRoom.id}>{classRoom.name}</option>
                ))}
              </select>
              <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Worksheet title" />
              <select value={book} onChange={(event) => setBook(event.target.value)}>
                <option value="NCERT">NCERT</option>
                <option value="NCERT Exemplar">NCERT Exemplar</option>
                <option value="RD Sharma">RD Sharma</option>
                <option value="RS Agarwal">RS Agarwal</option>
              </select>
              <input value={chapter} onChange={(event) => setChapter(event.target.value)} placeholder="Chapter" />
              <input value={exercise} onChange={(event) => setExercise(event.target.value)} placeholder="Exercise" />
              <input value={questionRefs} onChange={(event) => setQuestionRefs(event.target.value)} placeholder="Question refs" />
              <textarea value={textContent} onChange={(event) => setTextContent(event.target.value)} placeholder="Paste questions or note text" />
              <div className="teacher-card-actions">
                <button className="teacher-button" type="submit" disabled={create.isPending}>
                  <Sparkles size={16} /> Save draft note
                </button>
                <Link className="teacher-button ghost" to={classId ? `/app/teacher/classes/${classId}?tab=knowledge` : '/app/teacher/classes'}>
                  Open class workspace
                </Link>
              </div>
            </form>
          ) : null}

          {mode === 'paste' ? (
            <form className="teacher-form" onSubmit={(event) => {
              event.preventDefault();
              if (classId && title.trim() && textContent.trim()) {
                create.mutate();
              }
            }}>
              <select value={classId} onChange={(event) => setClassId(event.target.value)}>
                {classes.map((classRoom) => (
                  <option key={classRoom.id} value={classRoom.id}>{classRoom.name}</option>
                ))}
              </select>
              <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Note title" />
              <textarea value={textContent} onChange={(event) => setTextContent(event.target.value)} placeholder="Paste worksheet text, solution notes, or extracted questions" />
              <button className="teacher-button" type="submit" disabled={create.isPending}>
                <BookOpen size={16} /> Save note
              </button>
            </form>
          ) : null}

          {mode === 'drafts' ? (
            <div className="teacher-table-wrap">
              <table className="teacher-table">
                <thead>
                  <tr>
                    <th>Draft</th>
                    <th>Class</th>
                    <th>Source</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {allNotes.map((note) => (
                    <tr key={note.id}>
                      <td>
                        <div className="teacher-table__title">{note.title}</div>
                        <div className="teacher-table__meta">{note.topic ?? note.chapter ?? note.kind}</div>
                      </td>
                      <td><div className="teacher-truncate">{note.classRoom.name}</div></td>
                      <td>{note.kind}</td>
                      <td>{formatShortDate(note.createdAt)}</td>
                      <td>
                        <div className="teacher-table__actions">
                          <Link className="teacher-link-inline" to={`/app/teacher/classes/${note.classRoom.id}?tab=knowledge`}>
                            Open
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {create.error ? <TeacherErrorState error={create.error} title="Could not save worksheet note" /> : null}
        </section>

        <aside className="teacher-stack">
          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>Recent notes</h2>
              </div>
            </div>
            {allNotes.slice(0, 8).map((item) => (
              <div className="teacher-feed-item" key={item.id}>
                <div className="teacher-feed-item__icon neutral"><BookOpen size={16} /></div>
                <div className="teacher-stack" style={{ gap: 2 }}>
                  <strong className="teacher-truncate">{item.title}</strong>
                  <div className="teacher-muted">{item.classRoom.name}</div>
                </div>
              </div>
            ))}
            {!allNotes.length ? <div className="teacher-empty">No notes saved yet.</div> : null}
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

  const rows = classes.map((classRoom, index) => {
    const assignments = assignmentQueries[index]?.data ?? [];
    const draftCount = assignments.filter((item) => item.status === 'DRAFT').length;
    const liveCount = assignments.filter((item) => item.status === 'PUBLISHED').length;
    const focus = (classRoom.pendingSubmissionsCount ?? 0) > 0
      ? `${classRoom.pendingSubmissionsCount} pending review`
      : liveCount > 0
        ? `${liveCount} live homework`
        : 'No live work yet';
    return { classRoom, draftCount, liveCount, focus };
  });

  return (
    <div className="teacher-stack teacher-page-stack">
      <PageHeader title="Lesson Plans" caption="Planning cues from homework and student load." />
      <MetricStrip
        items={[
          { label: 'Classes', value: classes.length, tone: 'primary' },
          { label: 'Review queues', value: classes.filter((item) => (item.pendingSubmissionsCount ?? 0) > 0).length, tone: 'warning' },
          { label: 'Live homework', value: rows.reduce((sum, row) => sum + row.liveCount, 0), tone: 'success' },
          { label: 'Students', value: classes.reduce((sum, item) => sum + item.studentCount, 0), tone: 'neutral' },
        ]}
      />
      <div className="teacher-command-grid">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Planning queue</h2>
            </div>
          </div>
          <div className="teacher-table-wrap">
            <table className="teacher-table">
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Drafts</th>
                  <th>Live</th>
                  <th>Pending</th>
                  <th>Focus</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ classRoom, draftCount, liveCount, focus }) => (
                  <tr key={classRoom.id}>
                    <td>
                      <div className="teacher-table__title">{classRoom.name}</div>
                      <div className="teacher-table__meta">{formatGradeLabel(classRoom.gradeLevel)}</div>
                    </td>
                    <td>{draftCount}</td>
                    <td>{liveCount}</td>
                    <td>{classRoom.pendingSubmissionsCount ?? 0}</td>
                    <td>{focus}</td>
                    <td>
                      <div className="teacher-table__actions">
                        <Link className="teacher-link-inline" to={`/app/teacher/classes/${classRoom.id}?tab=students`}>
                          Signals
                        </Link>
                        <Link className="teacher-link-inline" to={`/app/teacher/classes/${classRoom.id}?tab=homework`}>
                          Homework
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
          <section className="teacher-panel teacher-stack">
            <div className="teacher-section-head">
              <div>
                <h2>Focus classes</h2>
              </div>
            </div>
            {rows
              .slice()
              .sort((left, right) => (right.classRoom.pendingSubmissionsCount ?? 0) - (left.classRoom.pendingSubmissionsCount ?? 0))
              .slice(0, 6)
              .map(({ classRoom, focus }) => (
                <div className="teacher-feed-item" key={classRoom.id}>
                  <div className="teacher-feed-item__icon neutral"><GraduationCap size={16} /></div>
                  <div className="teacher-stack" style={{ gap: 2 }}>
                    <strong className="teacher-truncate">{classRoom.name}</strong>
                    <div className="teacher-muted">{focus}</div>
                  </div>
                </div>
              ))}
          </section>
        </aside>
      </div>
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

function buildHomeworkFeed(groups: Array<{ classRoom: TeacherClassRow; assignments: ClassAssignment[] }>) {
  return groups.flatMap(({ classRoom, assignments }) => {
    const items = [];
    if (classRoom.pendingSubmissionsCount) {
      items.push({
        classId: classRoom.id,
        tone: 'warning' as const,
        title: classRoom.name,
        body: `${classRoom.pendingSubmissionsCount} submissions need review.`,
        sortValue: classRoom.pendingSubmissionsCount,
      });
    }
    assignments.filter((assignment) => assignment.status === 'DRAFT').slice(0, 2).forEach((assignment) => {
      items.push({
        classId: classRoom.id,
        tone: 'neutral' as const,
        title: assignment.title,
        body: `Draft in ${classRoom.name}.`,
        sortValue: assignment.publishedAt ? new Date(assignment.publishedAt).getTime() : Date.now() - 1,
      });
    });
    assignments.filter((assignment) => assignment.status === 'PUBLISHED').slice(0, 2).forEach((assignment) => {
      items.push({
        classId: classRoom.id,
        tone: 'success' as const,
        title: assignment.title,
        body: assignment.dueAt ? `${classRoom.name} until ${formatShortDate(assignment.dueAt)}.` : `Live in ${classRoom.name}.`,
        sortValue: assignment.dueAt ? new Date(assignment.dueAt).getTime() : Date.now(),
      });
    });
    return items;
  }).sort((left, right) => right.sortValue - left.sortValue).slice(0, 10);
}

function statusTone(status: string) {
  if (status === 'PUBLISHED') return 'success';
  if (status === 'DRAFT') return 'warning';
  return 'muted';
}

function shortAssignmentStatus(status: string) {
  if (status === 'PUBLISHED') return 'Live';
  if (status === 'DRAFT') return 'Draft';
  if (status === 'CLOSED') return 'Closed';
  return status;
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
