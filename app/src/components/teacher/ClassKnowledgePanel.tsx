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
            <h2>NCERT and exemplar references</h2>
            <p className="teacher-muted">Use the global source list for classroom references and question drafting.</p>
          </div>
        </div>
        {global.error ? <TeacherErrorState error={global.error} title="Global curriculum references could not load" action={{ label: 'Retry', onClick: () => void global.refetch() }} /> : null}
        {(global.data ?? []).length ? (
          <div className="teacher-stack">
            {(global.data ?? []).map((item) => (
              <article className="teacher-feed-card" key={item.id}>
                <div className="teacher-feed-card__head">
                  <div className="teacher-stack" style={{ gap: 4 }}>
                    <strong>{item.title}</strong>
                    <div className="teacher-muted">{item.chapter ?? item.topic ?? item.kind}</div>
                  </div>
                  <span className="teacher-status-pill muted">{item.scope}</span>
                </div>
                {item.description ? <p className="teacher-feed-card__body">{item.description}</p> : null}
              </article>
            ))}
          </div>
        ) : <div className="teacher-empty">NCERT and exemplar references will appear here when the global library is seeded.</div>}
      </section>

      <aside className="teacher-stack">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-section-head">
            <div>
              <h2>Teacher notes</h2>
              <p className="teacher-muted">Paste explanations, worked solutions, or worksheet source notes for this class.</p>
            </div>
            <BookOpen size={18} color="var(--teacher-primary)" />
          </div>
          <form className="teacher-form" onSubmit={submit}>
            <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Note title" />
            <textarea value={textContent} onChange={(event) => setTextContent(event.target.value)} placeholder="Paste explanation, worked example, or source text" />
            <button className="teacher-button" type="submit" disabled={create.isPending}>
              <Plus size={16} /> Save note
            </button>
          </form>
          {create.error ? <TeacherErrorState error={create.error} title="Could not save teacher note" /> : null}
        </section>

        <section className="teacher-panel teacher-stack">
          <h2>Saved notes</h2>
          {(local.data ?? []).length ? (
            <div className="teacher-stack">
              {(local.data ?? []).map((item) => (
                <article className="teacher-feed-card" key={item.id}>
                  <div className="teacher-feed-card__head">
                    <div className="teacher-stack" style={{ gap: 4 }}>
                      <strong>{item.title}</strong>
                      <div className="teacher-muted">{item.topic ?? item.chapter ?? item.kind}</div>
                    </div>
                    <span className="teacher-status-pill success">{item.kind}</span>
                  </div>
                  {item.textContent ? <p className="teacher-feed-card__body teacher-text-break">{item.textContent.slice(0, 220)}{item.textContent.length > 220 ? '…' : ''}</p> : null}
                </article>
              ))}
            </div>
          ) : <div className="teacher-empty">No class notes saved yet.</div>}
        </section>
      </aside>
    </div>
  );
}
