import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from 'react';
import { FileUp, Printer, Save, Send, Sparkles } from 'lucide-react';
import TeacherErrorState from './TeacherErrorState';
import {
  createAssignmentFromWorksheet,
  fetchClassWorksheets,
  generateClassWorksheet,
  updateClassWorksheet,
  uploadClassWorksheet,
  type WorksheetDraft,
} from '../../lib/queries';

const SOURCE_OPTIONS = [
  { value: 'NCERT', label: 'NCERT' },
  { value: 'NCERT_EXEMPLAR', label: 'NCERT Exemplar' },
  { value: 'RD_SHARMA', label: 'RD Sharma' },
  { value: 'RS_AGARWAL', label: 'RS Agarwal' },
  { value: 'TEACHER_FREEFORM', label: 'Freeform' },
];

type WorksheetEditorState = {
  title: string;
  instructions: string;
  status: string;
  questions: Array<{ id?: string; prompt: string; answer: string; marks: string; questionRef: string; kind: string; sourceLabel: string }>;
};

function buildEditorState(worksheet: WorksheetDraft): WorksheetEditorState {
  return {
    title: worksheet.title,
    instructions: worksheet.instructions ?? '',
    status: worksheet.status,
    questions: worksheet.questions.map((question) => ({
      id: question.id,
      prompt: question.prompt,
      answer: question.answer ?? '',
      marks: question.marks?.toString() ?? '',
      questionRef: question.questionRef ?? '',
      kind: question.kind,
      sourceLabel: question.sourceLabel ?? '',
    })),
  };
}

export default function ClassWorksheetPanel({
  classId,
  gradeLevel,
}: {
  classId: string;
  gradeLevel?: string | null;
}) {
  const qc = useQueryClient();
  const worksheets = useQuery({
    queryKey: ['class-worksheets', classId],
    queryFn: () => fetchClassWorksheets(classId),
  });
  const [sourceKind, setSourceKind] = useState('NCERT');
  const [bookLabel, setBookLabel] = useState('NCERT');
  const [chapterLabel, setChapterLabel] = useState('');
  const [exerciseLabel, setExerciseLabel] = useState('');
  const [questionRefs, setQuestionRefs] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [title, setTitle] = useState('');
  const [selectedWorksheetId, setSelectedWorksheetId] = useState<string>('');
  const [editorState, setEditorState] = useState<WorksheetEditorState | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  useEffect(() => {
    if (!worksheets.data?.length) {
      setSelectedWorksheetId('');
      setEditorState(null);
      return;
    }
    const candidate =
      worksheets.data.find((worksheet) => worksheet.id === selectedWorksheetId) ??
      worksheets.data[0];
    setSelectedWorksheetId(candidate.id);
    setEditorState(buildEditorState(candidate));
  }, [selectedWorksheetId, worksheets.data]);

  const selectedWorksheet = useMemo(
    () => worksheets.data?.find((worksheet) => worksheet.id === selectedWorksheetId) ?? null,
    [selectedWorksheetId, worksheets.data],
  );

  const invalidate = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['class-worksheets', classId] }),
      qc.invalidateQueries({ queryKey: ['class-assignments', classId] }),
    ]);
  };

  const generate = useMutation({
    mutationFn: () => generateClassWorksheet(classId, {
      title: title || undefined,
      sourceKind,
      gradeLevel: gradeLevel ?? undefined,
      bookLabel: bookLabel || undefined,
      chapterLabel: chapterLabel || undefined,
      exerciseLabel: exerciseLabel || undefined,
      questionRefs: questionRefs || undefined,
      pastedText: pastedText || undefined,
    }),
    onSuccess: async (worksheet) => {
      setTitle('');
      setQuestionRefs('');
      setPastedText('');
      await invalidate();
      setSelectedWorksheetId(worksheet.id);
    },
  });

  const upload = useMutation({
    mutationFn: () => {
      const formData = new FormData();
      if (uploadFile) {
        formData.set('file', uploadFile);
      }
      if (uploadTitle.trim()) {
        formData.set('title', uploadTitle.trim());
      }
      formData.set('sourceKind', 'TEACHER_UPLOAD');
      if (gradeLevel) {
        formData.set('gradeLevel', gradeLevel);
      }
      return uploadClassWorksheet(classId, formData);
    },
    onSuccess: async (worksheet) => {
      setUploadTitle('');
      setUploadFile(null);
      await invalidate();
      setSelectedWorksheetId(worksheet.id);
    },
  });

  const save = useMutation({
    mutationFn: () => {
      if (!selectedWorksheet || !editorState) {
        throw new Error('Select a worksheet to save edits.');
      }
      return updateClassWorksheet(classId, selectedWorksheet.id, {
        title: editorState.title,
        instructions: editorState.instructions,
        status: editorState.status,
        questions: editorState.questions.map((question, index) => ({
          id: question.id,
          position: index,
          prompt: question.prompt,
          answer: question.answer || null,
          marks: question.marks ? Number(question.marks) : null,
          questionRef: question.questionRef || null,
          kind: question.kind,
          sourceLabel: question.sourceLabel || null,
        })),
      });
    },
    onSuccess: async (worksheet) => {
      await invalidate();
      setSelectedWorksheetId(worksheet.id);
    },
  });

  const publish = useMutation({
    mutationFn: (worksheetId: string) => createAssignmentFromWorksheet(classId, worksheetId),
    onSuccess: invalidate,
  });

  const submitGenerate = (event: FormEvent) => {
    event.preventDefault();
    generate.mutate();
  };

  const submitUpload = (event: FormEvent) => {
    event.preventDefault();
    if (!uploadFile) return;
    upload.mutate();
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setUploadFile(event.target.files?.[0] ?? null);
  };

  return (
    <div className="teacher-stack">
      <div className="teacher-two">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Worksheet builder</div>
              <h2>Generate from books or pasted text</h2>
            </div>
          </div>
          <form className="teacher-form" onSubmit={submitGenerate}>
            <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Worksheet title" />
            <div className="teacher-two">
              <select value={sourceKind} onChange={(event) => setSourceKind(event.target.value)}>
                {SOURCE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
              <input value={bookLabel} onChange={(event) => setBookLabel(event.target.value)} placeholder="Book" />
            </div>
            <div className="teacher-two">
              <input value={chapterLabel} onChange={(event) => setChapterLabel(event.target.value)} placeholder="Chapter name or number" />
              <input value={exerciseLabel} onChange={(event) => setExerciseLabel(event.target.value)} placeholder="Exercise" />
            </div>
            <input value={questionRefs} onChange={(event) => setQuestionRefs(event.target.value)} placeholder="Question refs, comma separated" />
            <textarea value={pastedText} onChange={(event) => setPastedText(event.target.value)} placeholder="Paste questions here if you already have them" />
            <button className="teacher-button" type="submit" disabled={generate.isPending}>
              <Sparkles size={16} />
              {generate.isPending ? 'Generating draft...' : 'Generate draft'}
            </button>
          </form>
          {generate.isError ? <TeacherErrorState error={generate.error} title="Worksheet generation failed" /> : null}
        </section>

        <section className="teacher-panel teacher-stack">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Self upload</div>
              <h2>Bring your own worksheet</h2>
            </div>
          </div>
          <form className="teacher-form" onSubmit={submitUpload}>
            <input value={uploadTitle} onChange={(event) => setUploadTitle(event.target.value)} placeholder="Optional title" />
            <input type="file" onChange={onFileChange} accept=".pdf,.png,.jpg,.jpeg" />
            <button className="teacher-button secondary" type="submit" disabled={upload.isPending || !uploadFile}>
              <FileUp size={16} />
              {upload.isPending ? 'Uploading...' : 'Upload worksheet'}
            </button>
          </form>
          <p className="teacher-muted">
            Upload a PDF or image, then open the draft to edit prompts, marks, and answer notes before sending it to homework.
          </p>
          {upload.isError ? <TeacherErrorState error={upload.error} title="Worksheet upload failed" /> : null}
        </section>
      </div>

      {worksheets.isError ? <TeacherErrorState error={worksheets.error} title="Worksheets could not load" /> : null}

      <div className="teacher-two teacher-two-balanced">
        <section className="teacher-panel teacher-stack">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Worksheet drafts</div>
              <h2>Saved classroom drafts</h2>
            </div>
          </div>
          {(worksheets.data ?? []).length ? (worksheets.data ?? []).map((worksheet) => (
            <button
              className={`teacher-selector-card ${worksheet.id === selectedWorksheetId ? 'is-active' : ''}`}
              key={worksheet.id}
              onClick={() => {
                setSelectedWorksheetId(worksheet.id);
                setEditorState(buildEditorState(worksheet));
              }}
              type="button"
            >
              <div className="teacher-row teacher-row-wrap">
                <div>
                  <strong>{worksheet.title}</strong>
                  <div className="teacher-muted">
                    {worksheet.sourceKind.replaceAll('_', ' ')} · {worksheet.questions.length} questions
                  </div>
                </div>
                <span className="teacher-chip subtle">{worksheet.status}</span>
              </div>
              <div className="teacher-meta">
                {worksheet.bookLabel ? <span className="teacher-chip subtle">{worksheet.bookLabel}</span> : null}
                {worksheet.chapterLabel ? <span className="teacher-chip subtle">{worksheet.chapterLabel}</span> : null}
                {worksheet.exerciseLabel ? <span className="teacher-chip subtle">{worksheet.exerciseLabel}</span> : null}
              </div>
              <div className="teacher-link-row">
                {worksheet.publishedAssignments.length ? `${worksheet.publishedAssignments.length} homework draft` : 'Ready to publish'}
              </div>
            </button>
          )) : <div className="teacher-empty">No worksheet drafts yet.</div>}
        </section>

        <section className="teacher-panel teacher-stack">
          <div className="teacher-panel-header">
            <div>
              <div className="teacher-eyebrow">Editor</div>
              <h2>{selectedWorksheet?.title ?? 'Select a worksheet'}</h2>
            </div>
            {selectedWorksheet ? (
              <div className="teacher-inline-actions">
                <button className="teacher-button secondary" type="button" onClick={() => window.print()}>
                  <Printer size={16} />
                  Print
                </button>
                <button className="teacher-button secondary" type="button" onClick={() => publish.mutate(selectedWorksheet.id)} disabled={publish.isPending}>
                  <Send size={16} />
                  Publish to homework
                </button>
              </div>
            ) : null}
          </div>
          {selectedWorksheet && editorState ? (
            <>
              <div className="teacher-form">
                <input
                  value={editorState.title}
                  onChange={(event) => setEditorState((current) => current ? { ...current, title: event.target.value } : current)}
                  placeholder="Worksheet title"
                />
                <textarea
                  value={editorState.instructions}
                  onChange={(event) => setEditorState((current) => current ? { ...current, instructions: event.target.value } : current)}
                  placeholder="Instructions"
                />
              </div>
              <div className="teacher-stack">
                {editorState.questions.map((question, index) => (
                  <div className="teacher-subpanel teacher-stack" key={question.id ?? `${selectedWorksheet.id}-${index}`}>
                    <div className="teacher-row teacher-row-wrap">
                      <strong>Question {index + 1}</strong>
                      <span className="teacher-chip subtle">{question.kind.replaceAll('_', ' ')}</span>
                    </div>
                    <textarea
                      value={question.prompt}
                      onChange={(event) => {
                        const next = [...editorState.questions];
                        next[index] = { ...next[index], prompt: event.target.value };
                        setEditorState({ ...editorState, questions: next });
                      }}
                    />
                    <div className="teacher-two">
                      <input
                        value={question.marks}
                        onChange={(event) => {
                          const next = [...editorState.questions];
                          next[index] = { ...next[index], marks: event.target.value };
                          setEditorState({ ...editorState, questions: next });
                        }}
                        placeholder="Marks"
                        type="number"
                        min="0"
                      />
                      <input
                        value={question.answer}
                        onChange={(event) => {
                          const next = [...editorState.questions];
                          next[index] = { ...next[index], answer: event.target.value };
                          setEditorState({ ...editorState, questions: next });
                        }}
                        placeholder="Answer note"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <button className="teacher-button" type="button" onClick={() => save.mutate()} disabled={save.isPending}>
                <Save size={16} />
                {save.isPending ? 'Saving...' : 'Save edits'}
              </button>
              {save.isError ? <TeacherErrorState error={save.error} title="Worksheet save failed" /> : null}
              {publish.isError ? <TeacherErrorState error={publish.error} title="Publishing worksheet failed" /> : null}
            </>
          ) : (
            <div className="teacher-empty">Select a worksheet draft to edit questions and push it into homework.</div>
          )}
        </section>
      </div>
    </div>
  );
}
