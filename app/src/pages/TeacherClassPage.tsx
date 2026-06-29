import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Copy, Megaphone } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import ClassAssignmentPanel from '../components/teacher/ClassAssignmentPanel';
import ClassKnowledgePanel from '../components/teacher/ClassKnowledgePanel';
import ClassStudentList from '../components/teacher/ClassStudentList';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell, { type TeacherSectionKey } from '../components/teacher/TeacherShell';
import {
  createClassAnnouncement,
  fetchClassAnnouncements,
  fetchTeacherClass,
} from '../lib/queries';
import { deriveClassIdentity } from '../lib/teacherClassroom';

type Tab = 'homework' | 'students' | 'announcements' | 'knowledge';

const tabSection: Record<Tab, TeacherSectionKey> = {
  homework: 'homework',
  students: 'students',
  announcements: 'announcements',
  knowledge: 'worksheets',
};

export default function TeacherClassPage() {
  const { classId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentTab = searchParams.get('tab');
  const tab: Tab = currentTab === 'students' || currentTab === 'announcements' || currentTab === 'knowledge' || currentTab === 'homework'
    ? currentTab
    : 'homework';
  const classRoom = useQuery({ queryKey: ['teacher-class', classId], queryFn: () => fetchTeacherClass(classId), enabled: !!classId });

  if (classRoom.error) {
    return (
      <TeacherShell classId={classId} section={tabSection[tab]}>
        <TeacherErrorState error={classRoom.error} title="Class workspace could not load" action={{ label: 'Try again', onClick: () => void classRoom.refetch() }} />
      </TeacherShell>
    );
  }

  const changeTab = (nextTab: Tab) => {
    setSearchParams({ tab: nextTab });
  };
  const joinUrl = `${window.location.origin}/app/join-class/${classRoom.data?.joinCode ?? ''}`;
  const identity = classRoom.data ? deriveClassIdentity(classRoom.data) : null;
  const summaryStats = [
    { label: 'Students', value: classRoom.data?.studentCount ?? 0 },
    { label: 'Homework', value: classRoom.data?.assignmentCount ?? 0 },
    { label: 'Pending', value: classRoom.data?.pendingSubmissionsCount ?? 0 },
  ];

  return (
    <TeacherShell classId={classId} section={tabSection[tab]}>
      <div className="teacher-stack teacher-page-stack">
        <section className="teacher-class-hero">
          <div className="teacher-class-hero__grid">
            <div className="teacher-class-hero__surface teacher-stack">
              <div className="teacher-page-head">
                <div>
                  <h1>{identity?.className ?? 'Class Workspace'}</h1>
                  <div className="teacher-page-head__meta">
                    <span className="teacher-chip">{identity?.subjectLabel ?? 'Mathematics'}</span>
                    <span className={`teacher-status-pill ${classRoom.data?.joinCodeEnabled ? 'success' : 'muted'}`}>
                      {classRoom.data?.joinCodeEnabled ? classRoom.data?.joinCode ?? 'Live' : 'Join paused'}
                    </span>
                  </div>
                </div>
                <div className="teacher-action-group">
                  <button className="teacher-button secondary" disabled={!classRoom.data?.joinCode} onClick={() => navigator.clipboard?.writeText(joinUrl)} type="button">
                    <Copy size={16} /> Copy join link
                  </button>
                </div>
              </div>

              <div className="teacher-summary-grid">
                <div className="teacher-summary-card">
                  <div className="teacher-summary-card__label">Current chapter</div>
                  <div className="teacher-summary-card__value teacher-wrap">{identity?.currentChapter ?? 'No chapter set'}</div>
                </div>
                <div className="teacher-summary-card">
                  <div className="teacher-summary-card__label">Current topic</div>
                  <div className="teacher-summary-card__value teacher-wrap">{identity?.currentTopic ?? 'No topic set'}</div>
                </div>
                <div className="teacher-summary-card">
                  <div className="teacher-summary-card__label">Progress</div>
                  <div className="teacher-summary-card__value">{identity?.chapterProgress ?? 0}%</div>
                </div>
              </div>

              <div className="teacher-progress-stack">
                <div className="teacher-progress-row">
                  <span className="teacher-progress-label teacher-truncate">Chapter progress</span>
                  <span className="teacher-progress-value">{identity?.chapterProgress ?? 0}%</span>
                </div>
                <Progress value={identity?.chapterProgress ?? 0} />
              </div>
            </div>

            <div className="teacher-class-hero__surface">
              <div className="teacher-class-hero__stats">
                {summaryStats.map((item) => (
                  <div className="teacher-summary-card" key={item.label}>
                    <div className="teacher-summary-card__label">{item.label}</div>
                    <div className="teacher-summary-card__value">{item.value}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
        <div className="teacher-tabs">
          {(['homework', 'students', 'announcements', 'knowledge'] as Tab[]).map((item) => (
            <button key={item} className={`teacher-tab ${tab === item ? 'active' : ''}`} onClick={() => changeTab(item)} type="button">
              {item === 'knowledge' ? 'Worksheets' : item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
        {tab === 'homework' ? <ClassAssignmentPanel classId={classId} /> : null}
        {tab === 'students' ? <ClassStudentList classId={classId} joinCode={classRoom.data?.joinCode} /> : null}
        {tab === 'announcements' ? <AnnouncementsTab classId={classId} /> : null}
        {tab === 'knowledge' ? <ClassKnowledgePanel classId={classId} /> : null}
      </div>
    </TeacherShell>
  );
}

function AnnouncementsTab({ classId }: { classId: string }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const announcements = useQuery({ queryKey: ['class-announcements', classId], queryFn: () => fetchClassAnnouncements(classId) });
  const create = useMutation({
    mutationFn: () => createClassAnnouncement(classId, { title, body }),
    onSuccess: async () => {
      setTitle('');
      setBody('');
      await qc.invalidateQueries({ queryKey: ['class-announcements', classId] });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim() && body.trim()) create.mutate();
  };

  return (
    <div className="teacher-command-grid">
      <section className="teacher-panel teacher-stack">
        <div className="teacher-section-head">
          <div>
            <h2>Updates</h2>
          </div>
          <Link className="teacher-button ghost" to="/app/teacher/announcements">All announcements</Link>
        </div>
        {announcements.error ? <TeacherErrorState error={announcements.error} title="Announcements could not load" action={{ label: 'Retry', onClick: () => void announcements.refetch() }} /> : null}
        {(announcements.data ?? []).length ? (
          <ScrollArea className="teacher-scroll-panel teacher-scroll-panel--list">
            <div className="teacher-stack">
              {(announcements.data ?? []).map((item) => (
                <article className="teacher-feed-card" key={item.id}>
                  <div className="teacher-feed-card__head">
                    <div className="teacher-stack" style={{ gap: 4 }}>
                      <strong className="teacher-truncate">{item.title}</strong>
                      <div className="teacher-muted">{new Date(item.publishedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
                    </div>
                    {item.pinned ? <span className="teacher-status-pill success">Pinned</span> : null}
                  </div>
                  <p className="teacher-feed-card__body teacher-wrap">{item.body}</p>
                </article>
              ))}
            </div>
          </ScrollArea>
        ) : null}
        {!announcements.isLoading && !(announcements.data ?? []).length ? <div className="teacher-empty">No announcements have been posted for this class yet.</div> : null}
      </section>
      <section className="teacher-panel teacher-stack">
        <div className="teacher-section-head">
          <div>
            <h2>Post update</h2>
          </div>
        </div>
        <form className="teacher-form" onSubmit={submit}>
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Announcement title" />
          <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Message to the class" />
          <button className="teacher-button" type="submit" disabled={create.isPending}>
            <Megaphone size={16} /> Publish
          </button>
        </form>
        {create.error ? <TeacherErrorState error={create.error} title="Could not create announcement" /> : null}
      </section>
    </div>
  );
}
