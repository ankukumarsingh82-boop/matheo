import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Copy, Megaphone } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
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
  const gradeLabel = classRoom.data?.gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade';
  const summaryStats = [
    { label: 'Students', value: classRoom.data?.studentCount ?? 0 },
    { label: 'Homework', value: classRoom.data?.assignmentCount ?? 0 },
    { label: 'Pending', value: classRoom.data?.pendingSubmissionsCount ?? 0 },
  ];

  return (
    <TeacherShell classId={classId} section={tabSection[tab]}>
      <div className="teacher-stack teacher-page-stack">
        <div className="teacher-page-head">
          <div>
            <h1>{classRoom.data?.name ?? 'Class Workspace'}</h1>
            <p className="teacher-muted teacher-text-break">
              {gradeLabel} · {classRoom.data?.subject ?? 'math'} · join code {classRoom.data?.joinCode ?? 'pending'}
            </p>
          </div>
          <div className="teacher-header-actions">
            <span className={`teacher-status-pill ${classRoom.data?.joinCodeEnabled ? 'success' : 'muted'}`}>
              {classRoom.data?.joinCodeEnabled ? classRoom.data?.joinCode ?? 'Live' : 'Join disabled'}
            </span>
            <button className="teacher-button secondary" disabled={!classRoom.data?.joinCode} onClick={() => navigator.clipboard?.writeText(joinUrl)} type="button">
              <Copy size={16} /> Copy join link
            </button>
          </div>
        </div>
        <div className="teacher-inline-stats teacher-inline-stats--wide">
          {summaryStats.map((item) => (
            <div className="teacher-inline-stat" key={item.label}>
              <strong>{item.value}</strong>
              <span>{item.label}</span>
            </div>
          ))}
        </div>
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
            <h2>Announcement stream</h2>
            <p className="teacher-muted">Recent updates for this class, with the newest notices first.</p>
          </div>
          <Link className="teacher-button ghost" to="/app/teacher/announcements">All announcements</Link>
        </div>
        {announcements.error ? <TeacherErrorState error={announcements.error} title="Announcements could not load" action={{ label: 'Retry', onClick: () => void announcements.refetch() }} /> : null}
        {(announcements.data ?? []).map((item) => (
          <article className="teacher-feed-card" key={item.id}>
            <div className="teacher-feed-card__head">
              <div className="teacher-stack" style={{ gap: 4 }}>
                <strong>{item.title}</strong>
                <div className="teacher-muted">{new Date(item.publishedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
              </div>
              {item.pinned ? <span className="teacher-status-pill success">Pinned</span> : null}
            </div>
            <p className="teacher-feed-card__body">{item.body}</p>
          </article>
        ))}
        {!announcements.isLoading && !(announcements.data ?? []).length ? <div className="teacher-empty">No announcements have been posted for this class yet.</div> : null}
      </section>
      <section className="teacher-panel teacher-stack">
        <div className="teacher-section-head">
          <div>
            <h2>Post update</h2>
            <p className="teacher-muted">Send a concise class update without leaving the workspace.</p>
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
