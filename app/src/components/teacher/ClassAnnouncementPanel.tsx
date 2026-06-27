import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useMemo, useState } from 'react';
import { Megaphone, Pencil, Pin, Trash2 } from 'lucide-react';
import TeacherErrorState from './TeacherErrorState';
import {
  createClassAnnouncement,
  deleteClassAnnouncement,
  fetchClassAnnouncements,
  updateClassAnnouncement,
  type ClassAnnouncement,
} from '../../lib/queries';

export default function ClassAnnouncementPanel({ classId }: { classId: string }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [editing, setEditing] = useState<ClassAnnouncement | null>(null);
  const announcements = useQuery({
    queryKey: ['class-announcements', classId],
    queryFn: () => fetchClassAnnouncements(classId),
  });
  const ordered = useMemo(
    () => [...(announcements.data ?? [])].sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt)),
    [announcements.data],
  );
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
        {ordered.length ? ordered.map((item) => (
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
