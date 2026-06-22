import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Copy, Megaphone, RefreshCw } from 'lucide-react';
import { useParams } from 'react-router-dom';
import ClassAssignmentPanel from '../components/teacher/ClassAssignmentPanel';
import ClassKnowledgePanel from '../components/teacher/ClassKnowledgePanel';
import ClassStudentList from '../components/teacher/ClassStudentList';
import TeacherShell from '../components/teacher/TeacherShell';
import {
  createClassAnnouncement,
  fetchClassAnnouncements,
  fetchTeacherClass,
  regenerateClassJoinCode,
  updateClassJoinCode,
} from '../lib/queries';

type Tab = 'knowledge' | 'homework' | 'students' | 'announcements' | 'settings';

export default function TeacherClassPage() {
  const { classId = '' } = useParams();
  const [tab, setTab] = useState<Tab>('knowledge');
  const classRoom = useQuery({ queryKey: ['teacher-class', classId], queryFn: () => fetchTeacherClass(classId), enabled: !!classId });

  return (
    <TeacherShell>
      <div className="teacher-page-head">
        <div>
          <h1>{classRoom.data?.name ?? 'Class Workspace'}</h1>
          <p className="teacher-muted">
            {classRoom.data?.gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade'} · {classRoom.data?.subject ?? 'math'} · {classRoom.data?.studentCount ?? 0} students
          </p>
        </div>
      </div>
      <div className="teacher-tabs">
        {(['knowledge', 'homework', 'students', 'announcements', 'settings'] as Tab[]).map((item) => (
          <button key={item} className={`teacher-tab ${tab === item ? 'active' : ''}`} onClick={() => setTab(item)} type="button">
            {item[0].toUpperCase() + item.slice(1)}
          </button>
        ))}
      </div>
      {tab === 'knowledge' ? <ClassKnowledgePanel classId={classId} /> : null}
      {tab === 'homework' ? <ClassAssignmentPanel classId={classId} /> : null}
      {tab === 'students' ? <ClassStudentList classId={classId} /> : null}
      {tab === 'announcements' ? <AnnouncementsTab classId={classId} /> : null}
      {tab === 'settings' ? <SettingsTab classId={classId} /> : null}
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
    <div className="teacher-two">
      <section className="teacher-panel">
        <h2>Create Announcement</h2>
        <form className="teacher-form" onSubmit={submit} style={{ marginTop: 14 }}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Announcement title" />
          <textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Message to the class" />
          <button className="teacher-button" type="submit"><Megaphone size={16} /> Publish</button>
        </form>
      </section>
      <section className="teacher-panel teacher-stack">
        <h2>Announcements</h2>
        {(announcements.data ?? []).map((item) => (
          <div className="teacher-row" key={item.id}>
            <div><strong>{item.title}</strong><div className="teacher-muted">{item.body}</div></div>
            {item.pinned ? <span className="teacher-chip">Pinned</span> : null}
          </div>
        ))}
        {!announcements.isLoading && !(announcements.data ?? []).length ? <div className="teacher-empty">No announcements yet.</div> : null}
      </section>
    </div>
  );
}

function SettingsTab({ classId }: { classId: string }) {
  const qc = useQueryClient();
  const classRoom = useQuery({ queryKey: ['teacher-class', classId], queryFn: () => fetchTeacherClass(classId) });
  const regenerate = useMutation({
    mutationFn: () => regenerateClassJoinCode(classId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['teacher-class', classId] }),
  });
  const toggle = useMutation({
    mutationFn: () => updateClassJoinCode(classId, { enabled: !(classRoom.data?.joinCodeEnabled ?? true) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['teacher-class', classId] }),
  });
  const joinUrl = `${window.location.origin}/join-class/${classRoom.data?.joinCode ?? ''}`;
  return (
    <section className="teacher-panel teacher-stack">
      <h2>Class Code</h2>
      <div className="teacher-row">
        <div>
          <strong>{classRoom.data?.joinCode ?? 'No code'}</strong>
          <div className="teacher-muted">{classRoom.data?.joinCodeEnabled ? 'Students can join with this code.' : 'Joining is disabled.'}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="teacher-button secondary" type="button" onClick={() => navigator.clipboard?.writeText(joinUrl)}><Copy size={16} /> Copy</button>
          <button className="teacher-button secondary" type="button" onClick={() => regenerate.mutate()}><RefreshCw size={16} /> Regenerate</button>
          <button className="teacher-button ghost" type="button" onClick={() => toggle.mutate()}>{classRoom.data?.joinCodeEnabled ? 'Disable' : 'Enable'}</button>
        </div>
      </div>
    </section>
  );
}
