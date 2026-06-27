import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useMemo, useState } from 'react';
import { Copy, Megaphone, Pencil, Pin, Trash2 } from 'lucide-react';
import { useParams, useSearchParams } from 'react-router-dom';
import ClassAssignmentPanel from '../components/teacher/ClassAssignmentPanel';
import ClassStudentList from '../components/teacher/ClassStudentList';
import ClassWorksheetPanel from '../components/teacher/ClassWorksheetPanel';
import LessonPlanPanel from '../components/teacher/LessonPlanPanel';
import TeacherErrorState from '../components/teacher/TeacherErrorState';
import TeacherShell from '../components/teacher/TeacherShell';
import {
  createClassAnnouncement,
  deleteClassAnnouncement,
  fetchClassAnnouncements,
  fetchTeacherClass,
  updateClassAnnouncement,
  type ClassAnnouncement,
} from '../lib/queries';

type Tab = 'overview' | 'worksheets' | 'homework' | 'students' | 'announcements' | 'lesson-plans';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'worksheets', label: 'Worksheets' },
  { id: 'homework', label: 'Homework' },
  { id: 'students', label: 'Students' },
  { id: 'announcements', label: 'Announcements' },
  { id: 'lesson-plans', label: 'Lesson Plans' },
];

export default function TeacherClassPage() {
  const { classId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') as Tab | null) ?? 'overview';
  const classRoom = useQuery({
    queryKey: ['teacher-class', classId],
    queryFn: () => fetchTeacherClass(classId),
    enabled: !!classId,
  });

  const joinLink = classRoom.data?.joinCode ? `${window.location.origin}/app/join-class/${classRoom.data.joinCode}` : '';

  return (
    <TeacherShell>
      {classRoom.isError ? <TeacherErrorState error={classRoom.error} title="Class workspace could not load" /> : null}
      <div className="teacher-stack teacher-stack-lg">
        <section className="teacher-panel">
          <div className="teacher-page-head">
            <div>
              <div className="teacher-eyebrow">Class workspace</div>
              <h1>{classRoom.data?.name ?? 'Class workspace'}</h1>
              <p className="teacher-muted">
                {(classRoom.data?.gradeLevel?.replace('CLASS_', 'Class ') ?? 'Mixed grade')} · {classRoom.data?.subject ?? 'math'} · {classRoom.data?.studentCount ?? 0} students
              </p>
            </div>
            <div className="teacher-inline-actions">
              <div className="teacher-chip">{classRoom.data?.joinCode ?? 'No code'}</div>
              <button className="teacher-button secondary" type="button" onClick={() => joinLink && navigator.clipboard?.writeText(joinLink)} disabled={!joinLink}>
                <Copy size={16} />
                Copy join link
              </button>
            </div>
          </div>
        </section>

        <div className="teacher-tabs">
          {TABS.map((item) => (
            <button
              key={item.id}
              className={`teacher-tab ${tab === item.id ? 'active' : ''}`}
              onClick={() => setSearchParams({ tab: item.id })}
              type="button"
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'overview' ? <OverviewTab classId={classId} /> : null}
        {tab === 'worksheets' ? <ClassWorksheetPanel classId={classId} gradeLevel={classRoom.data?.gradeLevel} /> : null}
        {tab === 'homework' ? <ClassAssignmentPanel classId={classId} /> : null}
        {tab === 'students' ? <ClassStudentList classId={classId} classRoom={classRoom.data} /> : null}
        {tab === 'announcements' ? <AnnouncementsTab classId={classId} /> : null}
        {tab === 'lesson-plans' ? <LessonPlanPanel classId={classId} gradeLevel={classRoom.data?.gradeLevel} /> : null}
      </div>
    </TeacherShell>
  );
}

function OverviewTab({ classId }: { classId: string }) {
  const announcements = useQuery({
    queryKey: ['class-announcements', classId],
    queryFn: () => fetchClassAnnouncements(classId),
  });

  const pinned = useMemo(
    () => (announcements.data ?? []).filter((announcement) => announcement.pinned).slice(0, 3),
    [announcements.data],
  );

  return (
    <div className="teacher-two teacher-two-balanced">
      <section className="teacher-panel teacher-stack">
        <div className="teacher-panel-header">
          <div>
            <div className="teacher-eyebrow">What to do next</div>
            <h2>Classroom launch sequence</h2>
          </div>
        </div>
        <div className="teacher-action-grid teacher-action-grid-compact">
          <div className="teacher-action-card teacher-action-card-compact">
            <h3>Worksheets</h3>
            <p>Generate a clean draft from NCERT, Exemplar, RD Sharma, RS Agarwal, or your own uploaded copy.</p>
          </div>
          <div className="teacher-action-card teacher-action-card-compact">
            <h3>Homework</h3>
            <p>Turn the best worksheet into homework and track submissions once the class roster is active.</p>
          </div>
          <div className="teacher-action-card teacher-action-card-compact">
            <h3>Student analytics</h3>
            <p>Open any student to see history, weak concepts, recurring errors, and answer copies.</p>
          </div>
        </div>
      </section>
      <section className="teacher-panel teacher-stack">
        <div className="teacher-panel-header">
          <div>
            <div className="teacher-eyebrow">Pinned updates</div>
            <h2>Announcements snapshot</h2>
          </div>
        </div>
        {announcements.isError ? <TeacherErrorState error={announcements.error} title="Announcements snapshot failed" /> : null}
        {pinned.length ? pinned.map((announcement) => (
          <div className="teacher-subpanel teacher-stack" key={announcement.id}>
            <div className="teacher-row teacher-row-wrap">
              <strong>{announcement.title}</strong>
              <span className="teacher-chip subtle">Pinned</span>
            </div>
            <p className="teacher-muted">{announcement.body}</p>
          </div>
        )) : <div className="teacher-empty">No pinned announcements yet. Use the Announcements tab to post one.</div>}
      </section>
    </div>
  );
}

function AnnouncementsTab({ classId }: { classId: string }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [editing, setEditing] = useState<ClassAnnouncement | null>(null);
  const announcements = useQuery({
    queryKey: ['class-announcements', classId],
    queryFn: () => fetchClassAnnouncements(classId),
  });
  const create = useMutation({
    mutationFn: () => createClassAnnouncement(classId, { title, body }),
    onSuccess: async () => {
      setTitle('');
      setBody('');
      await qc.invalidateQueries({ queryKey: ['class-announcements', classId] });
    },
  });
  const update = useMutation({
    mutationFn: (payload: Partial<ClassAnnouncement> & { id: string }) => updateClassAnnouncement(classId, payload.id, payload),
    onSuccess: async () => {
      setEditing(null);
      await qc.invalidateQueries({ queryKey: ['class-announcements', classId] });
    },
  });
  const remove = useMutation({
    mutationFn: (announcementId: string) => deleteClassAnnouncement(classId, announcementId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['class-announcements', classId] }),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim() && body.trim()) create.mutate();
  };

  return (
    <div className="teacher-two">
      <section className="teacher-panel teacher-stack">
        <div className="teacher-panel-header">
          <div>
            <div className="teacher-eyebrow">Announcement composer</div>
            <h2>Post to the classroom</h2>
          </div>
        </div>
        <form className="teacher-form" onSubmit={submit}>
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Announcement title" />
          <textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Message to the class" />
          <button className="teacher-button" type="submit" disabled={create.isPending}>
            <Megaphone size={16} />
            {create.isPending ? 'Posting...' : 'Publish'}
          </button>
        </form>
        {create.isError ? <TeacherErrorState error={create.error} title="Announcement publish failed" /> : null}
      </section>

      <section className="teacher-panel teacher-stack">
        <div className="teacher-panel-header">
          <div>
            <div className="teacher-eyebrow">Announcement board</div>
            <h2>Classroom updates</h2>
          </div>
        </div>
        {announcements.isError ? <TeacherErrorState error={announcements.error} title="Announcements could not load" /> : null}
        {(announcements.data ?? []).length ? (announcements.data ?? []).map((item) => (
          <div className="teacher-subpanel teacher-stack" key={item.id}>
            {editing?.id === item.id ? (
              <>
                <input value={editing.title} onChange={(event) => setEditing({ ...editing, title: event.target.value })} />
                <textarea value={editing.body} onChange={(event) => setEditing({ ...editing, body: event.target.value })} />
                <div className="teacher-inline-actions">
                  <button
                    className="teacher-button secondary"
                    type="button"
                    onClick={() => update.mutate({
                      id: editing.id,
                      title: editing.title,
                      body: editing.body,
                      pinned: editing.pinned,
                      expiresAt: editing.expiresAt,
                    })}
                  >
                    <Pencil size={16} />
                    Save
                  </button>
                  <button className="teacher-button ghost" type="button" onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </>
            ) : (
              <>
                <div className="teacher-row teacher-row-wrap">
                  <div>
                    <strong>{item.title}</strong>
                    <div className="teacher-muted">{new Date(item.publishedAt).toLocaleString()}</div>
                  </div>
                  {item.pinned ? <span className="teacher-chip">Pinned</span> : null}
                </div>
                <p className="teacher-muted">{item.body}</p>
                <div className="teacher-inline-actions">
                  <button className="teacher-button secondary" type="button" onClick={() => setEditing(item)}>
                    <Pencil size={16} />
                    Edit
                  </button>
                  <button
                    className="teacher-button ghost"
                    type="button"
                    onClick={() => update.mutate({ id: item.id, pinned: !item.pinned })}
                  >
                    <Pin size={16} />
                    {item.pinned ? 'Unpin' : 'Pin'}
                  </button>
                  <button className="teacher-button ghost" type="button" onClick={() => remove.mutate(item.id)}>
                    <Trash2 size={16} />
                    Delete
                  </button>
                </div>
              </>
            )}
          </div>
        )) : <div className="teacher-empty">No announcements yet.</div>}
        {update.isError ? <TeacherErrorState error={update.error} title="Announcement update failed" /> : null}
        {remove.isError ? <TeacherErrorState error={remove.error} title="Announcement delete failed" /> : null}
      </section>
    </div>
  );
}
