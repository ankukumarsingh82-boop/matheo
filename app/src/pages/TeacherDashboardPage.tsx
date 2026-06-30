import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { AlertTriangle, ArrowRight, BookOpen, ClipboardList, Megaphone, Plus, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Progress } from '@/components/ui/progress';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherScrollFrame from '../components/teacher/TeacherScrollFrame';
import TeacherShell from '../components/teacher/TeacherShell';
import { createTeacherClass, fetchTeacherClasses, type TeacherClassRow } from '../lib/queries';
import { buildTeacherClassName, deriveClassIdentity, formatGradeLabel } from '../lib/teacherClassroom';

export default function TeacherDashboardPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [gradeLevel, setGradeLevel] = useState('CLASS_12');
  const [section, setSection] = useState('A');
  const [currentChapter, setCurrentChapter] = useState('');
  const [currentTopic, setCurrentTopic] = useState('');
  const classes = useQuery({ queryKey: ['teacher-classes'], queryFn: fetchTeacherClasses });
  const create = useMutation({
    mutationFn: () => createTeacherClass({
      name: buildTeacherClassName({ gradeLevel, section, name: '' }),
      gradeLevel,
      section,
      subject: 'math',
      currentChapter: currentChapter || undefined,
      currentTopic: currentTopic || currentChapter || undefined,
    }),
    onSuccess: async (created) => {
      setSection('A');
      setCurrentChapter('');
      setCurrentTopic('');
      await qc.invalidateQueries({ queryKey: ['teacher-classes'] });
      navigate(`/app/teacher/classes/${created.id}`);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (gradeLevel.trim() && section.trim()) {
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
  const averageProgress = rows.length
    ? Math.round(rows.reduce((sum, item) => sum + (deriveClassIdentity(item).chapterProgress ?? 0), 0) / rows.length)
    : 0;
  const attentionFeed = buildDashboardFeed(rows);
  const busiestClasses = rows
    .slice()
    .sort((left, right) => (right.pendingSubmissionsCount ?? 0) - (left.pendingSubmissionsCount ?? 0))
    .slice(0, 5);
  const momentumClasses = rows
    .slice()
    .sort((left, right) => (deriveClassIdentity(right).chapterProgress ?? 0) - (deriveClassIdentity(left).chapterProgress ?? 0))
    .slice(0, 4);

  return (
    <TeacherShell section="dashboard">
      <div className="teacher-stack teacher-page-stack">
        <PageHeader title="Teacher workspace" caption="Classes, review, and publishing in one view." />
        <section className="teacher-workspace-hero">
          <div className="teacher-workspace-hero__copy">
            <span className="teacher-workspace-hero__eyebrow">Live overview</span>
            <h2>{rows.length ? `${rows.length} active classes across Mathematics` : 'Set up your first Mathematics class'}</h2>
            <p className="teacher-muted">
              {rows.length
                ? `${totalPending} submissions need review, ${liveCodes} join codes are live, and chapter progress is averaging ${averageProgress}%.`
                : 'Create a class, set the current chapter, and start sharing homework with students.'}
            </p>
            <MetricStrip
              items={[
                { label: 'Classes', value: rows.length, tone: 'primary' },
                { label: 'Students', value: totalStudents, tone: 'neutral' },
                { label: 'Homework', value: totalAssignments, tone: 'neutral' },
                { label: 'Pending', value: totalPending, tone: totalPending ? 'warning' : 'success' },
                { label: 'Live codes', value: liveCodes, tone: liveCodes ? 'success' : 'neutral' },
              ]}
            />
          </div>
          <div className="teacher-workspace-hero__panel">
            <div className="teacher-workspace-hero__panel-head">
              <div>
                <div className="teacher-summary-card__label">Class momentum</div>
                <strong>{averageProgress}% average chapter completion</strong>
              </div>
            </div>
            <div className="teacher-workspace-hero__pulse">
              {(momentumClasses.length ? momentumClasses : rows.slice(0, 3)).map((classRoom) => {
                const identity = deriveClassIdentity(classRoom);
                return (
                  <div className="teacher-pulse-row" key={classRoom.id}>
                    <div className="teacher-pulse-row__head">
                      <strong className="teacher-truncate">{identity.className}</strong>
                      <span>{identity.chapterProgress ?? 0}%</span>
                    </div>
                    <div className="teacher-pulse-row__meta">
                      <span className="teacher-truncate">{identity.currentChapter}</span>
                      <span>{classRoom.pendingSubmissionsCount ?? 0} waiting</span>
                    </div>
                    <Progress value={identity.chapterProgress ?? 0} />
                  </div>
                );
              })}
              {!rows.length ? (
                <div className="teacher-empty teacher-empty--left">Your first class will appear here once created.</div>
              ) : null}
            </div>
          </div>
        </section>

        {!rows.length ? (
          <div className="teacher-dashboard-grid">
            <section className="teacher-panel teacher-stack">
              <div className="teacher-section-head">
                <div>
                  <h2>Create your first class</h2>
                </div>
              </div>
              <div className="teacher-next-grid">
                <ActionLink icon={<Users size={16} />} title="Students" body="Roster" to="/app/teacher/classes" />
                <ActionLink icon={<BookOpen size={16} />} title="Worksheets" body="Drafts" to="/app/teacher/worksheets" />
                <ActionLink icon={<ClipboardList size={16} />} title="Homework" body="Review" to="/app/teacher/homework" />
                <ActionLink icon={<Megaphone size={16} />} title="Announcements" body="Updates" to="/app/teacher/announcements" />
              </div>
            </section>
            <CreateClassCard
              createError={create.error}
              createPending={create.isPending}
              gradeLevel={gradeLevel}
              section={section}
              currentChapter={currentChapter}
              currentTopic={currentTopic}
              onGradeLevelChange={setGradeLevel}
              onSectionChange={setSection}
              onCurrentChapterChange={setCurrentChapter}
              onCurrentTopicChange={setCurrentTopic}
              onSubmit={submit}
            />
          </div>
        ) : (
          <>
            <div className="teacher-dashboard-shell">
              <div className="teacher-dashboard-main teacher-stack">
                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Your classes</h2>
                    </div>
                    <Link className="teacher-button ghost" to="/app/teacher/classes">All classes</Link>
                  </div>
                  <TeacherScrollFrame auto={rows.length <= 5} scrollbars="both" tone="table">
                    <table className="teacher-table teacher-table--compact">
                      <thead>
                        <tr>
                          <th>Class</th>
                          <th>Subject</th>
                          <th>Current chapter</th>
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
                            <td className="teacher-table__cell">
                              <div className="teacher-table__title">{deriveClassIdentity(classRoom).className}</div>
                              <div className="teacher-table__meta teacher-truncate">{deriveClassIdentity(classRoom).currentTopic}</div>
                            </td>
                            <td className="teacher-table__cell">{deriveClassIdentity(classRoom).subjectLabel}</td>
                            <td className="teacher-table__cell">
                              <div className="teacher-progress-stack">
                                <div className="teacher-progress-row">
                                  <span className="teacher-progress-label teacher-truncate">{deriveClassIdentity(classRoom).currentChapter}</span>
                                  <span className="teacher-progress-value">{deriveClassIdentity(classRoom).chapterProgress ?? 0}%</span>
                                </div>
                                <Progress value={deriveClassIdentity(classRoom).chapterProgress ?? 0} />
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
                              <div className="teacher-action-group">
                                <Link className="teacher-action-chip" to={`/app/teacher/classes/${classRoom.id}`}>Open</Link>
                                <Link className="teacher-action-chip" to={`/app/teacher/classes/${classRoom.id}?tab=students`}>Roster</Link>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TeacherScrollFrame>
                </section>

                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Class health</h2>
                    </div>
                    <Link className="teacher-button ghost" to="/app/teacher/homework">Homework tracker</Link>
                  </div>
                  <TeacherScrollFrame auto={busiestClasses.length <= 4} tone="list">
                    <div className="teacher-class-health-list">
                      {busiestClasses.map((classRoom) => {
                        const identity = deriveClassIdentity(classRoom);
                        const reviewLoad = Math.min(
                          100,
                          Math.round(((classRoom.pendingSubmissionsCount ?? 0) / Math.max(classRoom.studentCount || 1, 1)) * 100),
                        );

                        return (
                          <article className="teacher-class-health-row" key={classRoom.id}>
                            <div className="teacher-class-health-row__head">
                              <div className="teacher-stack" style={{ gap: 4 }}>
                                <strong className="teacher-truncate">{identity.className}</strong>
                                <div className="teacher-muted teacher-truncate">{identity.currentChapter}</div>
                              </div>
                              <span className={`teacher-status-pill ${reviewLoad > 35 ? 'warning' : 'success'}`}>
                                {classRoom.pendingSubmissionsCount ?? 0} waiting
                              </span>
                            </div>
                            <div className="teacher-class-health-row__meta">
                              <span>{classRoom.assignmentCount} homework</span>
                              <span>{classRoom.studentCount} students</span>
                              <span>{identity.chapterProgress ?? 0}% chapter</span>
                            </div>
                            <div className="teacher-progress-stack">
                              <div className="teacher-progress-row">
                                <span className="teacher-progress-label">Review load</span>
                                <span className="teacher-progress-value">{reviewLoad}%</span>
                              </div>
                              <Progress value={reviewLoad} />
                            </div>
                            <div className="teacher-action-group">
                              <Link className="teacher-action-chip" to={`/app/teacher/classes/${classRoom.id}?tab=homework`}>Review</Link>
                              <Link className="teacher-action-chip" to={`/app/teacher/classes/${classRoom.id}`}>Open class</Link>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </TeacherScrollFrame>
                </section>
              </div>

              <aside className="teacher-dashboard-side teacher-stack">
                <CreateClassCard
                  createError={create.error}
                  createPending={create.isPending}
                  gradeLevel={gradeLevel}
                  section={section}
                  currentChapter={currentChapter}
                  currentTopic={currentTopic}
                  onGradeLevelChange={setGradeLevel}
                  onSectionChange={setSection}
                  onCurrentChapterChange={setCurrentChapter}
                  onCurrentTopicChange={setCurrentTopic}
                  onSubmit={submit}
                />
                <section className="teacher-panel teacher-stack">
                  <div className="teacher-section-head">
                    <div>
                      <h2>Review queue</h2>
                    </div>
                  </div>
                  {attentionFeed.length ? (
                    <TeacherScrollFrame auto={attentionFeed.length <= 4} tone="list">
                      <div className="teacher-stack">
                        {attentionFeed.map((item) => (
                          <div className="teacher-feed-item" key={`${item.title}-${item.body}`}>
                            <div className={`teacher-feed-item__icon ${item.tone}`}>
                              {item.tone === 'warning' ? <AlertTriangle size={16} /> : item.tone === 'success' ? <BookOpen size={16} /> : <Megaphone size={16} />}
                            </div>
                            <div className="teacher-stack" style={{ gap: 2 }}>
                              <strong className="teacher-truncate">{item.title}</strong>
                              <div className="teacher-muted teacher-truncate">{item.body}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </TeacherScrollFrame>
                  ) : <div className="teacher-empty">No classes need attention.</div>}
                </section>
                <section className="teacher-panel teacher-stack">
                <div className="teacher-section-head">
                  <div>
                    <h2>Command center</h2>
                  </div>
                </div>
                <div className="teacher-next-grid">
                  <ActionLink icon={<BookOpen size={16} />} title="Worksheets" body="Draft, publish" to="/app/teacher/worksheets" />
                  <ActionLink icon={<ClipboardList size={16} />} title="Homework" body="Review queue" to="/app/teacher/homework" />
                  <ActionLink icon={<Users size={16} />} title="Students" body="Roster, analytics" to="/app/teacher/students" />
                </div>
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
  gradeLevel,
  section,
  currentChapter,
  currentTopic,
  createPending,
  createError,
  onGradeLevelChange,
  onSectionChange,
  onCurrentChapterChange,
  onCurrentTopicChange,
  onSubmit,
}: {
  gradeLevel: string;
  section: string;
  currentChapter: string;
  currentTopic: string;
  createPending: boolean;
  createError: unknown;
  onGradeLevelChange: (value: string) => void;
  onSectionChange: (value: string) => void;
  onCurrentChapterChange: (value: string) => void;
  onCurrentTopicChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  const className = buildTeacherClassName({ gradeLevel, section, name: '' });

  return (
    <section className="teacher-panel teacher-create-card teacher-stack">
      <div className="teacher-section-head">
        <div>
          <h2>Create class</h2>
        </div>
      </div>
      <form className="teacher-form" onSubmit={onSubmit}>
        <div className="teacher-summary-grid">
          <div className="teacher-summary-card">
            <div className="teacher-summary-card__label">Class name</div>
            <div className="teacher-summary-card__value">{className}</div>
          </div>
          <div className="teacher-summary-card">
            <div className="teacher-summary-card__label">Subject</div>
            <div className="teacher-summary-card__value">Mathematics</div>
          </div>
        </div>
        <div className="teacher-two teacher-worksheet-form-row">
          <select value={gradeLevel} onChange={(event) => onGradeLevelChange(event.target.value)}>
            {['CLASS_7', 'CLASS_8', 'CLASS_9', 'CLASS_10', 'CLASS_11', 'CLASS_12'].map((grade) => (
              <option key={grade} value={grade}>{formatGradeLabel(grade)}</option>
            ))}
          </select>
          <input value={section} onChange={(event) => onSectionChange(event.target.value.toUpperCase().slice(0, 3))} placeholder="Section" />
        </div>
        <input value={currentChapter} onChange={(event) => onCurrentChapterChange(event.target.value)} placeholder="Current chapter" />
        <input value={currentTopic} onChange={(event) => onCurrentTopicChange(event.target.value)} placeholder="Current topic" />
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
          title: deriveClassIdentity(classRoom).className,
          body: `${classRoom.pendingSubmissionsCount} waiting`,
          score: (classRoom.pendingSubmissionsCount ?? 0) + 10,
        });
      }
      if (classRoom.joinCodeEnabled && classRoom.joinCode) {
        items.push({
          tone: 'neutral' as const,
          title: `${deriveClassIdentity(classRoom).className} join code`,
          body: classRoom.joinCode,
          score: 2,
        });
      }
      if (classRoom.assignmentCount > 0) {
        items.push({
          tone: 'success' as const,
          title: `${deriveClassIdentity(classRoom).className} live work`,
          body: `${classRoom.assignmentCount} homework`,
          score: classRoom.assignmentCount,
        });
      }
      return items;
    })
    .sort((left, right) => right.score - left.score)
    .slice(0, 6);
}
