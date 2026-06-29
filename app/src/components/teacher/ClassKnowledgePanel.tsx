import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { BookOpen, Plus } from 'lucide-react';
import TeacherErrorState from './TeacherErrorState';
import {
  createClassTextKnowledge,
  fetchClassKnowledge,
  fetchGlobalClassKnowledge,
} from '../../lib/queries';

export default function ClassKnowledgePanel({ classId }: { classId: string }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [textContent, setTextContent] = useState('');
  const local = useQuery({ queryKey: ['class-knowledge', classId], queryFn: () => fetchClassKnowledge(classId) });
  const global = useQuery({ queryKey: ['class-global-knowledge', classId], queryFn: () => fetchGlobalClassKnowledge(classId) });
  const create = useMutation({
    mutationFn: () => createClassTextKnowledge(classId, { title, textContent }),
    onSuccess: async () => {
      setTitle('');
      setTextContent('');
      await qc.invalidateQueries({ queryKey: ['class-knowledge', classId] });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !textContent.trim()) return;
    create.mutate();
  };

  if (local.error) {
    return <TeacherErrorState error={local.error} title="Worksheet source notes could not load" action={{ label: 'Try again', onClick: () => void local.refetch() }} />;
  }

  return (
    <div className="teacher-command-grid">
      <section className="teacher-panel teacher-stack">
        <div className="teacher-section-head">
          <div>
            <h2>Saved notes</h2>
          </div>
        </div>
        <form className="teacher-form" onSubmit={submit}>
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Note title" />
          <textarea value={textContent} onChange={(event) => setTextContent(event.target.value)} placeholder="Paste explanation, worked example, or source text" />
          <button className="teacher-button" type="submit" disabled={create.isPending}>
            <Plus size={16} /> Save note
          </button>
        </form>
        {create.error ? <TeacherErrorState error={create.error} title="Could not save teacher note" /> : null}
        {(local.data ?? []).length ? (
          <div className="teacher-table-wrap">
            <table className="teacher-table">
              <thead>
                <tr>
                  <th>Note</th>
                  <th>Type</th>
                  <th>Topic</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {(local.data ?? []).map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="teacher-table__title">{item.title}</div>
                      {item.textContent ? <div className="teacher-table__meta teacher-wrap">{item.textContent.slice(0, 120)}{item.textContent.length > 120 ? '…' : ''}</div> : null}
                    </td>
                    <td>
                      <span className="teacher-status-pill success">Note</span>
                    </td>
                    <td>{item.topic ?? item.chapter ?? item.kind}</td>
                    <td>{new Date(item.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="teacher-empty">No class notes saved yet.</div>}
      </section>

      <aside className="teacher-stack">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Global references</h2>
            </div>
            <BookOpen size={18} color="var(--teacher-primary)" />
          </div>
          {global.error ? <TeacherErrorState error={global.error} title="Global curriculum references could not load" action={{ label: 'Retry', onClick: () => void global.refetch() }} /> : null}
          {(global.data ?? []).length ? (
            <div className="teacher-stack">
              {(global.data ?? []).map((item) => (
                <article className="teacher-feed-card" key={item.id}>
                  <div className="teacher-feed-card__head">
                    <div className="teacher-stack" style={{ gap: 2 }}>
                      <strong className="teacher-wrap">{item.title}</strong>
                      <div className="teacher-table__meta">{item.chapter ?? item.topic ?? item.kind}</div>
                    </div>
                    <span className="teacher-status-pill muted">Global</span>
                  </div>
                  {item.description ? <p className="teacher-feed-card__body">{item.description}</p> : null}
                </article>
              ))}
            </div>
          ) : <div className="teacher-empty">NCERT and exemplar references will appear here when the library is seeded.</div>}
        </section>
      </aside>
    </div>
  );
}
