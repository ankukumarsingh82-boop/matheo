import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { BookMarked, Save, Sparkles } from 'lucide-react';
import TeacherErrorState from './TeacherErrorState';
import {
  fetchClassLessonPlans,
  generateClassLessonPlan,
  updateClassLessonPlan,
  type LessonPlanDraft,
} from '../../lib/queries';

type LessonPlanEditorState = {
  title: string;
  topic: string;
  teachingGoal: string;
  homeworkNote: string;
  blocks: Array<{ id?: string; title: string; body: string; durationMin: string; kind: string }>;
};

function buildEditorState(plan: LessonPlanDraft): LessonPlanEditorState {
  return {
    title: plan.title,
    topic: plan.topic,
    teachingGoal: plan.teachingGoal ?? '',
    homeworkNote: plan.homeworkNote ?? '',
    blocks: plan.blocks.map((block) => ({
      id: block.id,
      title: block.title,
      body: block.body,
      durationMin: block.durationMin?.toString() ?? '',
      kind: block.kind,
    })),
  };
}

export default function LessonPlanPanel({
  classId,
  gradeLevel,
}: {
  classId: string;
  gradeLevel?: string | null;
}) {
  const qc = useQueryClient();
  const lessonPlans = useQuery({
    queryKey: ['class-lesson-plans', classId],
    queryFn: () => fetchClassLessonPlans(classId),
  });
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [durationMin, setDurationMin] = useState('45');
  const [teacherNotes, setTeacherNotes] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [editorState, setEditorState] = useState<LessonPlanEditorState | null>(null);

  useEffect(() => {
    if (!lessonPlans.data?.length) {
      setSelectedPlanId('');
      setEditorState(null);
      return;
    }
    const candidate = lessonPlans.data.find((plan) => plan.id === selectedPlanId) ?? lessonPlans.data[0];
    setSelectedPlanId(candidate.id);
    setEditorState(buildEditorState(candidate));
  }, [lessonPlans.data, selectedPlanId]);

  const selectedPlan = useMemo(
    () => lessonPlans.data?.find((plan) => plan.id === selectedPlanId) ?? null,
    [lessonPlans.data, selectedPlanId],
  );

  const invalidate = () => qc.invalidateQueries({ queryKey: ['class-lesson-plans', classId] });

  const generate = useMutation({
    mutationFn: () => generateClassLessonPlan(classId, {
      title: title || undefined,
      topic,
      durationMin: durationMin ? Number(durationMin) : undefined,
      gradeLevel: gradeLevel ?? undefined,
      teacherNotes: teacherNotes || undefined,
    }),
    onSuccess: async (plan) => {
      setTitle('');
      setTopic('');
      setTeacherNotes('');
      setDurationMin('45');
      await invalidate();
      setSelectedPlanId(plan.id);
    },
  });

  const save = useMutation({
    mutationFn: () => {
      if (!selectedPlan || !editorState) {
        throw new Error('Select a lesson plan to save.');
      }
      return updateClassLessonPlan(classId, selectedPlan.id, {
        title: editorState.title,
        topic: editorState.topic,
        teachingGoal: editorState.teachingGoal,
        homeworkNote: editorState.homeworkNote,
        blocks: editorState.blocks.map((block, index) => ({
          id: block.id,
          position: index,
          kind: block.kind,
          title: block.title,
          body: block.body,
          durationMin: block.durationMin ? Number(block.durationMin) : null,
        })),
      });
    },
    onSuccess: async (plan) => {
      await invalidate();
      setSelectedPlanId(plan.id);
    },
  });

  const submitGenerate = (event: FormEvent) => {
    event.preventDefault();
    if (!topic.trim()) return;
    generate.mutate();
  };

  return (
    <div className="teacher-two teacher-two-balanced">
      <section className="teacher-panel teacher-stack">
        <div className="teacher-panel-header">
          <div>
            <div className="teacher-eyebrow">Lesson plan generator</div>
            <h2>Build the class flow</h2>
          </div>
        </div>
        <form className="teacher-form" onSubmit={submitGenerate}>
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Optional title" />
          <input value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Topic" />
          <input value={durationMin} onChange={(event) => setDurationMin(event.target.value)} placeholder="Duration in minutes" type="number" min="10" />
          <textarea value={teacherNotes} onChange={(event) => setTeacherNotes(event.target.value)} placeholder="Teacher notes, constraints, or classroom context" />
          <button className="teacher-button" type="submit" disabled={generate.isPending}>
            <Sparkles size={16} />
            {generate.isPending ? 'Generating...' : 'Generate lesson plan'}
          </button>
        </form>
        {generate.isError ? <TeacherErrorState error={generate.error} title="Lesson plan generation failed" /> : null}
        <div className="teacher-stack">
          <div className="teacher-eyebrow">Saved plans</div>
          {(lessonPlans.data ?? []).length ? (lessonPlans.data ?? []).map((plan) => (
            <button
              className={`teacher-selector-card ${plan.id === selectedPlanId ? 'is-active' : ''}`}
              key={plan.id}
              onClick={() => {
                setSelectedPlanId(plan.id);
                setEditorState(buildEditorState(plan));
              }}
              type="button"
            >
              <div className="teacher-row teacher-row-wrap">
                <div>
                  <strong>{plan.title}</strong>
                  <div className="teacher-muted">{plan.topic} · {plan.blocks.length} blocks</div>
                </div>
                <span className="teacher-chip subtle">{plan.status}</span>
              </div>
            </button>
          )) : <div className="teacher-empty">No lesson plans yet.</div>}
        </div>
      </section>

      <section className="teacher-panel teacher-stack">
        <div className="teacher-panel-header">
          <div>
            <div className="teacher-eyebrow">Lesson plan editor</div>
            <h2>{selectedPlan?.title ?? 'Select a lesson plan'}</h2>
          </div>
          {selectedPlan ? (
            <button className="teacher-button secondary" type="button" onClick={() => save.mutate()} disabled={save.isPending}>
              <Save size={16} />
              {save.isPending ? 'Saving...' : 'Save'}
            </button>
          ) : null}
        </div>
        {selectedPlan && editorState ? (
          <>
            <div className="teacher-form">
              <input
                value={editorState.title}
                onChange={(event) => setEditorState((current) => current ? { ...current, title: event.target.value } : current)}
                placeholder="Plan title"
              />
              <input
                value={editorState.topic}
                onChange={(event) => setEditorState((current) => current ? { ...current, topic: event.target.value } : current)}
                placeholder="Topic"
              />
              <textarea
                value={editorState.teachingGoal}
                onChange={(event) => setEditorState((current) => current ? { ...current, teachingGoal: event.target.value } : current)}
                placeholder="Teaching goal"
              />
              <textarea
                value={editorState.homeworkNote}
                onChange={(event) => setEditorState((current) => current ? { ...current, homeworkNote: event.target.value } : current)}
                placeholder="Homework note"
              />
            </div>
            <div className="teacher-stack">
              {editorState.blocks.map((block, index) => (
                <div className="teacher-subpanel teacher-stack" key={block.id ?? `${selectedPlan.id}-${index}`}>
                  <div className="teacher-row teacher-row-wrap">
                    <div className="teacher-link-row"><BookMarked size={16} /> {block.kind.replaceAll('_', ' ')}</div>
                    <input
                      value={block.durationMin}
                      onChange={(event) => {
                        const next = [...editorState.blocks];
                        next[index] = { ...next[index], durationMin: event.target.value };
                        setEditorState({ ...editorState, blocks: next });
                      }}
                      placeholder="Min"
                      type="number"
                      min="0"
                    />
                  </div>
                  <input
                    value={block.title}
                    onChange={(event) => {
                      const next = [...editorState.blocks];
                      next[index] = { ...next[index], title: event.target.value };
                      setEditorState({ ...editorState, blocks: next });
                    }}
                    placeholder="Block title"
                  />
                  <textarea
                    value={block.body}
                    onChange={(event) => {
                      const next = [...editorState.blocks];
                      next[index] = { ...next[index], body: event.target.value };
                      setEditorState({ ...editorState, blocks: next });
                    }}
                    placeholder="Block body"
                  />
                </div>
              ))}
            </div>
            {save.isError ? <TeacherErrorState error={save.error} title="Lesson plan save failed" /> : null}
          </>
        ) : (
          <div className="teacher-empty">Generate or select a lesson plan to refine the classroom sequence.</div>
        )}
      </section>
    </div>
  );
}
