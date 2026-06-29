import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { BookOpenCheck, Check, ChevronDown, Clock3, FileUp, LibraryBig, ListChecks, Plus, Send, Sparkles, Trash2 } from 'lucide-react';
import MathText from '../MathText';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Separator } from '../ui/separator';
import {
  createAssignmentFromWorksheet,
  createClassWorksheet,
  fetchClassWorksheets,
  generateClassWorksheet,
  uploadClassWorksheet,
  type WorksheetDraft,
  type WorksheetQuestion,
} from '../../lib/queries';
import {
  addQuestionToCustomPaper,
  clearCustomQuestionPaper,
  fetchCustomQuestionPaper,
  fetchMathHelperChapters,
  generateChapterTest,
  type AssessmentDifficulty,
  type AssessmentQuestionType,
  type MathHelperAssessmentQuestion,
  type MathHelperAssessmentResponse,
} from '../../lib/mathHelper';

const GENERATED_ASSESSMENT_KEY = 'vedora.teacher.generated-assessment';
const classLevels = [7, 8, 9, 10, 11, 12] as const;
const countOptions = [5, 10, 15, 20, 25, 30, 40] as const;

const SOURCE_OPTIONS = [
  { value: 'NCERT', label: 'NCERT' },
  { value: 'NCERT_EXEMPLAR', label: 'NCERT Exemplar' },
  { value: 'RD_SHARMA', label: 'RD Sharma' },
  { value: 'RS_AGARWAL', label: 'RS Agarwal' },
  { value: 'TEACHER_FREEFORM', label: 'Freeform' },
];

type TeacherWorksheetView = 'launchpad' | 'generated' | 'custom-paper';

type GeneratedAssessmentState = {
  assessment: MathHelperAssessmentResponse;
  source: 'chapter';
};

function backendMessage(error: any) {
  const message = error?.response?.data?.error?.message
    ?? error?.response?.data?.message
    ?? error?.message
    ?? 'backend error';
  return typeof message === 'string' ? message.replace(/^Solver failed:\s*/i, '') : message;
}

function gradeLevelToNumber(gradeLevel?: string | null) {
  const match = gradeLevel?.match(/CLASS_(\d+)/);
  return match ? Number(match[1]) : 10;
}

function formatQuestionType(value?: string | null) {
  if (!value) return 'Question';
  return value
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatDifficulty(question: MathHelperAssessmentQuestion) {
  if (question.difficultyTag?.trim()) {
    return question.difficultyTag.charAt(0).toUpperCase() + question.difficultyTag.slice(1);
  }
  return question.difficultyLevel ? `Level ${question.difficultyLevel}` : 'Mixed';
}

function formatFocusLabel(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return value;

  return trimmed
    .replace(/^C(\d+)_/i, 'Class $1 ')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function assessmentQuestionToWorksheetQuestion(question: MathHelperAssessmentQuestion, index: number): WorksheetQuestion {
  return {
    position: index,
    kind: question.questionType || 'QUESTION',
    questionRef: question.questionId || null,
    prompt: question.body,
    answer: question.answer ?? null,
    marks: question.questionType === 'MCQ' ? 1 : 2,
    sourceLabel: question.source || question.chapterCode || null,
    options: question.options?.length ? { choices: question.options } : null,
    solution: question.solution ?? null,
    metadata: {
      classLevel: question.classLevel,
      chapterCode: question.chapterCode ?? null,
      topicCode: question.topicCode ?? null,
      conceptCodes: question.conceptCodes,
      difficultyLevel: question.difficultyLevel,
      difficultyTag: question.difficultyTag ?? null,
      estimatedTimeSec: question.estimatedTimeSec,
    },
  };
}

function isGeneratedAssessmentState(value: unknown): value is GeneratedAssessmentState {
  const candidate = value as GeneratedAssessmentState | null;
  return !!candidate?.assessment && Array.isArray(candidate.assessment.questions) && candidate.source === 'chapter';
}

function loadStoredAssessment(storageKey: string) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isGeneratedAssessmentState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function ConfigSelect({
  children,
  label,
  onChange,
  value,
  wide,
}: {
  children: ReactNode;
  label: string;
  onChange: (value: string) => void;
  value: number | string;
  wide?: boolean;
}) {
  return (
    <label className={wide ? 'stitch-test-config-card__field stitch-test-config-card__field--wide' : 'stitch-test-config-card__field'}>
      <span>{label}</span>
      <div className="stitch-select-wrap">
        <select className="stitch-select" onChange={(event) => onChange(event.target.value)} value={value}>
          {children}
        </select>
        <ChevronDown className="stitch-select__icon" size={16} />
      </div>
    </label>
  );
}

export default function ClassWorksheetPanel({
  classId,
  gradeLevel,
}: {
  classId: string;
  gradeLevel?: string | null;
}) {
  const qc = useQueryClient();
  const defaultClassLevel = gradeLevelToNumber(gradeLevel);
  const storageKey = useMemo(() => `${GENERATED_ASSESSMENT_KEY}.${classId}`, [classId]);
  const [view, setView] = useState<TeacherWorksheetView>('launchpad');
  const [message, setMessage] = useState<string | null>(null);
  const [chapterClassLevel, setChapterClassLevel] = useState(defaultClassLevel);
  const [chapterCode, setChapterCode] = useState('');
  const [chapterDifficulty, setChapterDifficulty] = useState<AssessmentDifficulty>('medium');
  const [chapterQuestionType, setChapterQuestionType] = useState<AssessmentQuestionType>('MCQ');
  const [chapterQuestionCount, setChapterQuestionCount] = useState(10);
  const [generatedState, setGeneratedState] = useState<GeneratedAssessmentState | null>(() => loadStoredAssessment(storageKey));
  const [addedQuestionIds, setAddedQuestionIds] = useState<Set<string>>(() => new Set());
  const [sourceKind, setSourceKind] = useState('NCERT');
  const [bookLabel, setBookLabel] = useState('NCERT');
  const [chapterLabel, setChapterLabel] = useState('');
  const [exerciseLabel, setExerciseLabel] = useState('');
  const [questionRefs, setQuestionRefs] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [title, setTitle] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);

  const chapters = useQuery({ queryKey: ['math-helper-chapters'], queryFn: fetchMathHelperChapters });
  const customPaper = useQuery({ queryKey: ['custom-question-paper'], queryFn: fetchCustomQuestionPaper });
  const worksheets = useQuery({
    queryKey: ['class-worksheets', classId],
    queryFn: () => fetchClassWorksheets(classId),
  });

  useEffect(() => {
    setChapterClassLevel(defaultClassLevel);
    setChapterCode('');
  }, [defaultClassLevel]);

  useEffect(() => {
    setGeneratedState(loadStoredAssessment(storageKey));
    setAddedQuestionIds(new Set());
  }, [storageKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!generatedState) {
      sessionStorage.removeItem(storageKey);
      return;
    }
    sessionStorage.setItem(storageKey, JSON.stringify(generatedState));
  }, [generatedState, storageKey]);

  const chapterOptions = useMemo(
    () => (chapters.data ?? []).filter((chapter) => chapter.classLevel === chapterClassLevel),
    [chapters.data, chapterClassLevel],
  );

  const invalidateWorksheets = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['class-worksheets', classId] }),
      qc.invalidateQueries({ queryKey: ['class-assignments', classId] }),
    ]);
  };

  const buildFromSource = useMutation({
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
    onSuccess: async () => {
      setTitle('');
      setQuestionRefs('');
      setPastedText('');
      setMessage('Worksheet draft created. You can publish it from Drafts.');
      await invalidateWorksheets();
    },
    onError: (error: any) => {
      setMessage(`Could not create worksheet draft: ${backendMessage(error)}`);
    },
  });

  const uploadWorksheet = useMutation({
    mutationFn: () => {
      const formData = new FormData();
      if (uploadFile) formData.set('file', uploadFile);
      if (uploadTitle.trim()) formData.set('title', uploadTitle.trim());
      formData.set('sourceKind', 'TEACHER_UPLOAD');
      if (gradeLevel) formData.set('gradeLevel', gradeLevel);
      return uploadClassWorksheet(classId, formData);
    },
    onSuccess: async () => {
      setUploadTitle('');
      setUploadFile(null);
      setMessage('Uploaded worksheet saved as a draft.');
      await invalidateWorksheets();
    },
    onError: (error: any) => {
      setMessage(`Could not upload worksheet: ${backendMessage(error)}`);
    },
  });

  const saveGeneratedAsDraft = useMutation({
    mutationFn: () => {
      if (!generatedAssessment) throw new Error('Generate a paper first.');
      return createClassWorksheet(classId, {
        title: generatedAssessment.title,
        sourceKind: 'TEACHER_FREEFORM',
        gradeLevel: generatedAssessment.classLevel ? `CLASS_${generatedAssessment.classLevel}` : gradeLevel ?? undefined,
        bookLabel: 'Chapter-wise test',
        chapterLabel: generatedAssessment.chapterCode ?? (chapterCode || undefined),
        instructions: 'Solve all questions carefully and show complete working.',
        questions: generatedAssessment.questions.map(assessmentQuestionToWorksheetQuestion),
      });
    },
    onSuccess: async () => {
      setMessage('Generated paper saved as a worksheet draft.');
      await invalidateWorksheets();
    },
    onError: (error: any) => {
      setMessage(`Could not save generated paper as draft: ${backendMessage(error)}`);
    },
  });

  const saveCustomAsDraft = useMutation({
    mutationFn: () => {
      if (!customPaperQuestions.length) throw new Error('Custom paper has no questions.');
      return createClassWorksheet(classId, {
        title: customPaper.data?.title ?? 'Custom Question Paper',
        sourceKind: 'TEACHER_FREEFORM',
        gradeLevel: gradeLevel ?? undefined,
        bookLabel: 'Custom paper',
        instructions: 'Solve all questions carefully and show complete working.',
        questions: customPaperQuestions.map((item, index) => assessmentQuestionToWorksheetQuestion(item.question, index)),
      });
    },
    onSuccess: async () => {
      setMessage('Custom paper saved as a worksheet draft.');
      await invalidateWorksheets();
    },
    onError: (error: any) => {
      setMessage(`Could not save custom paper as draft: ${backendMessage(error)}`);
    },
  });

  const publishWorksheet = useMutation({
    mutationFn: (worksheetId: string) => createAssignmentFromWorksheet(classId, worksheetId),
    onSuccess: async () => {
      setMessage('Worksheet published to homework.');
      await invalidateWorksheets();
    },
    onError: (error: any) => {
      setMessage(`Could not publish worksheet: ${backendMessage(error)}`);
    },
  });

  const chapterTest = useMutation({
    mutationFn: () => generateChapterTest({
      classLevel: chapterClassLevel,
      chapterCode,
      difficulty: chapterDifficulty,
      questionType: chapterQuestionType,
      questionCount: chapterQuestionCount,
    }),
    onSuccess: (assessment) => {
      setMessage(null);
      setGeneratedState({ assessment, source: 'chapter' });
      setAddedQuestionIds(new Set());
      setView('generated');
    },
    onError: (error: any) => {
      setMessage(`Could not generate chapter test: ${backendMessage(error)}`);
    },
  });

  const addQuestion = useMutation({
    mutationFn: (question: MathHelperAssessmentQuestion) => addQuestionToCustomPaper({
      question,
      assessmentTitle: generatedState?.assessment.title,
      sourceType: generatedState?.source,
    }),
    onSuccess: (result, question) => {
      setAddedQuestionIds((current) => new Set(current).add(question.questionId));
      setMessage(result.added ? 'Added to your custom question paper.' : 'That question is already in your custom paper.');
      qc.invalidateQueries({ queryKey: ['custom-question-paper'] });
    },
    onError: (error: any) => {
      const nextMessage = error?.response?.data?.error?.message ?? error?.response?.data?.message ?? error?.message ?? 'Could not add question.';
      setMessage(typeof nextMessage === 'string' ? nextMessage : 'Could not add question.');
    },
  });

  const clearPaper = useMutation({
    mutationFn: clearCustomQuestionPaper,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['custom-question-paper'] });
    },
  });

  const generatedAssessment = generatedState?.assessment;
  const generatedFocus = generatedAssessment?.revisionFocus.filter(Boolean) ?? [];
  const customPaperQuestions = customPaper.data?.questions ?? [];

  const startChapterTest = () => {
    if (!chapterCode) {
      setMessage('Choose a chapter before generating the chapter-wise test.');
      return;
    }
    chapterTest.mutate();
  };

  const submitBuildFromSource = (event: FormEvent) => {
    event.preventDefault();
    buildFromSource.mutate();
  };

  const submitUpload = (event: FormEvent) => {
    event.preventDefault();
    if (!uploadFile) {
      setMessage('Choose a PDF or image before uploading a worksheet.');
      return;
    }
    uploadWorksheet.mutate();
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setUploadFile(event.target.files?.[0] ?? null);
  };

  const deletePaper = () => {
    if (!customPaperQuestions.length || clearPaper.isPending) return;
    const confirmed = window.confirm('Delete this custom question paper and start fresh? This removes all saved questions from it.');
    if (confirmed) clearPaper.mutate();
  };

  return (
    <div className="teacher-stack teacher-worksheet-runtime">
      <div className="teacher-worksheet-main-grid">
        <section className="teacher-panel teacher-worksheet-launch">
          <div className="teacher-worksheet-launch__head">
            <div>
              <div className="teacher-eyebrow">Create worksheets</div>
              <h2>Generate, build, or upload</h2>
              <p className="teacher-muted">Every path saves into Worksheet Drafts, where it can be published as homework.</p>
            </div>
            <button className="teacher-button secondary" onClick={() => setView('custom-paper')} type="button">
              <LibraryBig size={16} />
              Custom paper ({customPaper.data?.questionCount ?? 0})
            </button>
          </div>

          <div className="teacher-worksheet-tool-grid">
            <section className="teacher-subpanel teacher-stack">
              <div>
                <div className="teacher-eyebrow">Student logic</div>
                <h3>Chapter-wise test</h3>
              </div>
              <div className="stitch-test-config-card__grid stitch-test-config-card__grid--chapter teacher-worksheet-config-grid">
                <ConfigSelect label="Class" value={chapterClassLevel} onChange={(value) => { setChapterClassLevel(Number(value)); setChapterCode(''); }}>
                  {classLevels.map((value) => <option key={value} value={value}>{`Class ${value}`}</option>)}
                </ConfigSelect>
                <ConfigSelect label="Chapter" value={chapterCode} onChange={setChapterCode} wide>
                  <option value="">{chapters.isLoading ? 'Loading chapters...' : 'Select chapter'}</option>
                  {chapterOptions.map((chapter) => (
                    <option key={chapter.chapterCode} value={chapter.chapterCode}>
                      {`${chapter.chapterNumber}. ${chapter.titleEn}`}
                    </option>
                  ))}
                </ConfigSelect>
                <ConfigSelect label="Difficulty" value={chapterDifficulty} onChange={(value) => setChapterDifficulty(value as AssessmentDifficulty)}>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="difficult">Hard</option>
                </ConfigSelect>
                <ConfigSelect label="Type" value={chapterQuestionType} onChange={(value) => setChapterQuestionType(value as AssessmentQuestionType)}>
                  <option value="MCQ">MCQ</option>
                  <option value="FREE_RESPONSE">Descriptive</option>
                </ConfigSelect>
                <ConfigSelect label="Questions" value={chapterQuestionCount} onChange={(value) => setChapterQuestionCount(Number(value))}>
                  {countOptions.map((value) => <option key={value} value={value}>{value}</option>)}
                </ConfigSelect>
              </div>
              <div className="teacher-inline-actions">
                <button className="teacher-button" disabled={chapterTest.isPending || !chapterCode} onClick={startChapterTest} type="button">
                  <Sparkles size={16} />
                  {chapterTest.isPending ? 'Generating...' : 'Generate'}
                </button>
                {generatedAssessment ? (
                  <button className="teacher-button secondary" onClick={() => setView('generated')} type="button">
                    <BookOpenCheck size={16} />
                    Last paper
                  </button>
                ) : null}
              </div>
            </section>

            <section className="teacher-subpanel teacher-stack">
              <div>
                <div className="teacher-eyebrow">Books / pasted text</div>
                <h3>Worksheet builder</h3>
              </div>
              <form className="teacher-form teacher-worksheet-form" onSubmit={submitBuildFromSource}>
                <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Worksheet title" />
                <div className="teacher-two teacher-worksheet-form-row">
                  <select value={sourceKind} onChange={(event) => setSourceKind(event.target.value)}>
                    {SOURCE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                  <input value={bookLabel} onChange={(event) => setBookLabel(event.target.value)} placeholder="Book" />
                </div>
                <div className="teacher-two teacher-worksheet-form-row">
                  <input value={chapterLabel} onChange={(event) => setChapterLabel(event.target.value)} placeholder="Chapter" />
                  <input value={exerciseLabel} onChange={(event) => setExerciseLabel(event.target.value)} placeholder="Exercise" />
                </div>
                <input value={questionRefs} onChange={(event) => setQuestionRefs(event.target.value)} placeholder="Question refs, comma separated" />
                <textarea value={pastedText} onChange={(event) => setPastedText(event.target.value)} placeholder="Paste questions here if you already have them" />
                <button className="teacher-button" type="submit" disabled={buildFromSource.isPending}>
                  <Sparkles size={16} />
                  {buildFromSource.isPending ? 'Creating...' : 'Create draft'}
                </button>
              </form>
            </section>

            <section className="teacher-subpanel teacher-stack">
              <div>
                <div className="teacher-eyebrow">Self upload</div>
                <h3>Upload worksheet</h3>
              </div>
              <form className="teacher-form" onSubmit={submitUpload}>
                <input value={uploadTitle} onChange={(event) => setUploadTitle(event.target.value)} placeholder="Optional title" />
                <input type="file" onChange={onFileChange} accept=".pdf,.png,.jpg,.jpeg" />
                <button className="teacher-button secondary" type="submit" disabled={uploadWorksheet.isPending || !uploadFile}>
                  <FileUp size={16} />
                  {uploadWorksheet.isPending ? 'Uploading...' : 'Upload draft'}
                </button>
              </form>
            </section>
          </div>
          {message ? <div className="stitch-inline-note stitch-inline-note--warning">{message}</div> : null}
          {chapters.isError ? <div className="stitch-inline-note stitch-inline-note--warning">Could not load chapters.</div> : null}
        </section>

        <WorksheetDraftsPanel
          isLoading={worksheets.isLoading}
          onPublish={(worksheetId) => publishWorksheet.mutate(worksheetId)}
          publishPending={publishWorksheet.isPending}
          worksheets={worksheets.data ?? []}
        />
      </div>

      {view === 'launchpad' && !generatedAssessment ? (
        <section className="teacher-panel teacher-worksheet-empty-state">
          <div className="teacher-eyebrow">Ready</div>
          <h2>Select a chapter and generate a paper</h2>
          <p className="teacher-muted">Generated questions will appear here immediately with the same add-to-custom-paper flow used by students.</p>
        </section>
      ) : null}

      {view === 'generated' && generatedAssessment ? (
        <GeneratedPaperView
          addQuestion={addQuestion}
          addedQuestionIds={addedQuestionIds}
          assessment={generatedAssessment}
          focus={generatedFocus}
          onBack={() => setView('launchpad')}
          onOpenCustomPaper={() => setView('custom-paper')}
          onSaveDraft={() => saveGeneratedAsDraft.mutate()}
          saveDraftPending={saveGeneratedAsDraft.isPending}
        />
      ) : null}

      {view === 'custom-paper' ? (
        <CustomPaperView
          clearPaper={clearPaper}
          isLoading={customPaper.isLoading}
          onBack={() => setView(generatedAssessment ? 'generated' : 'launchpad')}
          onDelete={deletePaper}
          onSaveDraft={() => saveCustomAsDraft.mutate()}
          paper={customPaper.data ?? null}
          questions={customPaperQuestions}
          saveDraftPending={saveCustomAsDraft.isPending}
        />
      ) : null}
    </div>
  );
}

function WorksheetDraftsPanel({
  isLoading,
  onPublish,
  publishPending,
  worksheets,
}: {
  isLoading: boolean;
  onPublish: (worksheetId: string) => void;
  publishPending: boolean;
  worksheets: WorksheetDraft[];
}) {
  return (
    <section className="teacher-panel teacher-stack teacher-worksheet-drafts-panel">
      <div className="teacher-panel-header">
        <div>
          <div className="teacher-eyebrow">Worksheet drafts</div>
          <h2>Saved drafts</h2>
        </div>
        <span className="teacher-chip subtle">{isLoading ? 'Loading' : `${worksheets.length} drafts`}</span>
      </div>

      {worksheets.length ? (
        <div className="teacher-worksheet-draft-list">
          {worksheets.map((worksheet) => (
            <article className="teacher-subpanel teacher-worksheet-draft-card" key={worksheet.id}>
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
              <div className="teacher-worksheet-draft-card__footer">
                <span className="teacher-muted">
                  {worksheet.publishedAssignments.length ? `${worksheet.publishedAssignments.length} homework draft` : 'Not published yet'}
                </span>
                <button className="teacher-button secondary" disabled={publishPending} onClick={() => onPublish(worksheet.id)} type="button">
                  <Send size={16} />
                  Publish
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="teacher-empty">
          {isLoading ? 'Loading worksheet drafts...' : 'No drafts yet. Generate, build, upload, or save a custom paper as a draft.'}
        </div>
      )}
    </section>
  );
}

function GeneratedPaperView({
  addQuestion,
  addedQuestionIds,
  assessment,
  focus,
  onBack,
  onOpenCustomPaper,
  onSaveDraft,
  saveDraftPending,
}: {
  addQuestion: ReturnType<typeof useMutation<any, any, MathHelperAssessmentQuestion>>;
  addedQuestionIds: Set<string>;
  assessment: MathHelperAssessmentResponse;
  focus: string[];
  onBack: () => void;
  onOpenCustomPaper: () => void;
  onSaveDraft: () => void;
  saveDraftPending: boolean;
}) {
  return (
    <div className="stitch-generated-layout">
      <div className="stitch-generated-rail">
        <Card className="stitch-generated-summary">
          <CardHeader className="stitch-generated-summary__header">
            <div className="stitch-generated-summary__eyebrow">
              <Sparkles size={14} />
              <span>Generated paper</span>
            </div>
            <CardTitle>{assessment.title}</CardTitle>
            <CardDescription>Review the set and save the strongest questions into your custom paper.</CardDescription>
          </CardHeader>
          <CardContent className="stitch-generated-summary__content">
            <div className="stitch-generated-summary__stats">
              <div className="stitch-generated-summary__stat">
                <ListChecks size={16} />
                <div>
                  <span>Questions</span>
                  <strong>{assessment.questionCount}</strong>
                </div>
              </div>
              <div className="stitch-generated-summary__stat">
                <Clock3 size={16} />
                <div>
                  <span>Duration</span>
                  <strong>{`${assessment.durationMinutes} min`}</strong>
                </div>
              </div>
              <div className="stitch-generated-summary__stat">
                <BookOpenCheck size={16} />
                <div>
                  <span>Class</span>
                  <strong>{assessment.classLevel ? `Class ${assessment.classLevel}` : 'Adaptive mix'}</strong>
                </div>
              </div>
            </div>

            <Separator />

            <div className="stitch-generated-summary__focus">
              <div className="stitch-generated-summary__label">Revision focus</div>
              {focus.length ? (
                <div className="stitch-generated-summary__chips">
                  {focus.map((item) => (
                    <Badge key={item} variant="outline">{formatFocusLabel(item)}</Badge>
                  ))}
                </div>
              ) : (
                <div className="stitch-empty-inline">No focus tags were returned for this paper.</div>
              )}
            </div>

            <Separator />

            <div className="stitch-generated-summary__actions">
              <Button disabled={saveDraftPending} onClick={onSaveDraft} type="button">
                {saveDraftPending ? 'Saving...' : 'Save as draft'}
              </Button>
              <Button onClick={onBack} type="button">Generator</Button>
              <Button onClick={onOpenCustomPaper} type="button" variant="outline">Open custom paper</Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <QuestionListCard
        badge="Chapter test"
        description="Use Add to move selected questions into your custom paper."
        questions={assessment.questions.map((question) => ({ id: question.questionId, question }))}
        title={`${assessment.questionCount} questions`}
        renderAction={(question) => (
          <Button
            disabled={addQuestion.isPending || addedQuestionIds.has(question.questionId)}
            onClick={() => addQuestion.mutate(question)}
            size="sm"
            type="button"
            variant={addedQuestionIds.has(question.questionId) ? 'secondary' : 'outline'}
          >
            {addedQuestionIds.has(question.questionId) ? <Check size={14} /> : <Plus size={14} />}
            {addedQuestionIds.has(question.questionId) ? 'Added' : 'Add to custom paper'}
          </Button>
        )}
      />
    </div>
  );
}

function CustomPaperView({
  clearPaper,
  isLoading,
  onBack,
  onDelete,
  onSaveDraft,
  paper,
  questions,
  saveDraftPending,
}: {
  clearPaper: { isPending: boolean; isError: boolean };
  isLoading: boolean;
  onBack: () => void;
  onDelete: () => void;
  onSaveDraft: () => void;
  paper: { title: string; questionCount: number; durationMinutes: number } | null;
  questions: Array<{ id: string; sourceAssessment?: string | null; question: MathHelperAssessmentQuestion }>;
  saveDraftPending: boolean;
}) {
  if (!isLoading && questions.length === 0) {
    return (
      <section className="teacher-panel teacher-worksheet-empty-state">
        <div className="teacher-eyebrow">Custom paper</div>
        <h2>No saved questions yet</h2>
        <p className="teacher-muted">Generate a chapter-wise test and use Add on the questions you want to keep.</p>
        <button className="teacher-button secondary" onClick={onBack} type="button">Back to generator</button>
      </section>
    );
  }

  return (
    <div className="stitch-generated-layout">
      <div className="stitch-generated-rail">
        <Card className="stitch-generated-summary">
          <CardHeader className="stitch-generated-summary__header">
            <div className="stitch-generated-summary__eyebrow">
              <LibraryBig size={14} />
              <span>Saved paper</span>
            </div>
            <CardTitle>{paper?.title ?? 'Custom Question Paper'}</CardTitle>
            <CardDescription>Questions saved from generated chapter tests.</CardDescription>
          </CardHeader>
          <CardContent className="stitch-generated-summary__content">
            <div className="stitch-generated-summary__stats">
              <div className="stitch-generated-summary__stat">
                <ListChecks size={16} />
                <div>
                  <span>Questions</span>
                  <strong>{paper?.questionCount ?? 0}</strong>
                </div>
              </div>
              <div className="stitch-generated-summary__stat">
                <Clock3 size={16} />
                <div>
                  <span>Practice time</span>
                  <strong>{`${paper?.durationMinutes ?? 0} min`}</strong>
                </div>
              </div>
            </div>

            <Separator />

            <div className="stitch-generated-summary__actions">
              <Button disabled={saveDraftPending || !questions.length} onClick={onSaveDraft} type="button">
                {saveDraftPending ? 'Saving...' : 'Save as draft'}
              </Button>
              <Button onClick={onBack} type="button">Back</Button>
              <Button disabled={clearPaper.isPending} onClick={onDelete} type="button" variant="destructive">
                <Trash2 size={16} />
                {clearPaper.isPending ? 'Deleting...' : 'Delete paper'}
              </Button>
            </div>
            {clearPaper.isError ? <div className="stitch-inline-note stitch-inline-note--warning">Could not delete the paper. Try again.</div> : null}
          </CardContent>
        </Card>
      </div>

      <QuestionListCard
        badge="Custom"
        description="Saved permanently to this teacher account."
        questions={questions.map((item) => ({ id: item.id, question: item.question, sourceAssessment: item.sourceAssessment }))}
        title={isLoading ? 'Loading...' : `${questions.length} questions`}
      />
    </div>
  );
}

function QuestionListCard({
  badge,
  description,
  questions,
  renderAction,
  title,
}: {
  badge: string;
  description: string;
  questions: Array<{ id: string; question: MathHelperAssessmentQuestion; sourceAssessment?: string | null }>;
  renderAction?: (question: MathHelperAssessmentQuestion) => ReactNode;
  title: string;
}) {
  return (
    <Card className="stitch-generated-paper">
      <CardHeader className="stitch-generated-paper__header">
        <div>
          <div className="stitch-generated-paper__eyebrow">Question set</div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <Badge variant="secondary">{badge}</Badge>
      </CardHeader>
      <Separator />
      <div className="stitch-generated-paper__scroll">
        <div className="stitch-generated-paper__list">
          {questions.map((item, index) => {
            const question = item.question;
            return (
              <Card className="stitch-generated-question" key={item.id || `${question.body}-${index}`}>
                <CardContent className="stitch-generated-question__content">
                  <div className="stitch-generated-question__meta">
                    <Badge variant="accent">{`Q${index + 1}`}</Badge>
                    <Badge variant="outline">{formatQuestionType(question.questionType)}</Badge>
                    <Badge variant="outline">{formatDifficulty(question)}</Badge>
                    {item.sourceAssessment ? <Badge variant="secondary">{item.sourceAssessment}</Badge> : null}
                    <span>{`~${Math.max(1, Math.ceil((question.estimatedTimeSec ?? 120) / 60))} min`}</span>
                    {renderAction?.(question)}
                  </div>

                  <div className="stitch-generated-question__body">
                    <MathText text={question.body} />
                  </div>

                  {question.options?.length ? (
                    <div className="stitch-generated-question__options">
                      {question.options.map((option, optionIndex) => (
                        <div className="stitch-generated-question__option" key={`${item.id}-${optionIndex}`}>
                          <span className="stitch-generated-question__option-label">
                            {String.fromCharCode(65 + optionIndex)}
                          </span>
                          <MathText text={option} />
                        </div>
                      ))}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
