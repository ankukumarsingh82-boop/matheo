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

  return (
    <div className="teacher-two">
      <section className="teacher-panel teacher-stack">
        <h2>Global NCERT Library</h2>
        {global.isError ? <TeacherErrorState error={global.error} title="Global knowledge could not load" /> : null}
        {(global.data ?? []).length ? (global.data ?? []).map((item) => (
          <div className="teacher-row" key={item.id}>
            <div><strong>{item.title}</strong><div className="teacher-muted">{item.chapter ?? item.kind}</div></div>
            <span className="teacher-chip">{item.scope}</span>
          </div>
        )) : <div className="teacher-empty">Seeded NCERT and Exemplar items will appear here.</div>}
      </section>
      <section className="teacher-panel teacher-stack">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <h2>Teacher Knowledge</h2>
          <BookOpen size={19} color="#1d74ff" />
        </div>
        <form className="teacher-form" onSubmit={submit}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Note title" />
          <textarea value={textContent} onChange={(e) => setTextContent(e.target.value)} placeholder="Paste explanation, worked example, or class note" />
          <button className="teacher-button" type="submit" disabled={create.isPending}><Plus size={16} /> Add note</button>
        </form>
        {local.isError ? <TeacherErrorState error={local.error} title="Teacher knowledge could not load" /> : null}
        {create.isError ? <TeacherErrorState error={create.error} title="Teacher note could not be saved" /> : null}
        {(local.data ?? []).map((item) => (
          <div className="teacher-row" key={item.id}>
            <div><strong>{item.title}</strong><div className="teacher-muted">{item.topic ?? item.chapter ?? item.kind}</div></div>
            <span className="teacher-chip">{item.kind}</span>
          </div>
        ))}
      </section>
    </div>
  );
}
