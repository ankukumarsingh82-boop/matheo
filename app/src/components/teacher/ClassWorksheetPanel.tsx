import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChangeEvent, FormEvent, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BookOpenCheck, Check, ChevronDown, Clock3, FileUp, LibraryBig, ListChecks, Plus, Printer, Save, Send, Sparkles, Trash2 } from 'lucide-react';
import TeacherErrorState from './TeacherErrorState';
import MathText from '../MathText';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Separator } from '../ui/separator';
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

const GENERATED_ASSESSMENT_KEY = 'vedora.teacher.generated-assessment';
const classLevels = [7, 8, 9, 10, 11, 12] as const;
const countOptions = [5, 10, 15, 20, 25, 30, 40] as const;

type WorksheetEditorState = {
  title: string;
  instructions: string;
  status: string;
  questions: Array<{ id?: string; prompt: string; answer: string; marks: string; questionRef: string; kind: string; sourceLabel: string }>;
};

type TeacherWorksheetView = 'builder' | 'generated' | 'custom-paper';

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

function isGeneratedAssessmentState(value: unknown): value is GeneratedAssessmentState {
  const candidate = value as GeneratedAssessmentState | null;
  return !!candidate?.assessment && Array.isArray(candidate.assessment.questions) && candidate.source === 'chapter';
}

function loadStoredAssessment() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(GENERATED_ASSESSMENT_KEY);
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
  const [view, setView] = useState<TeacherWorksheetView>('builder');
  const [message, setMessage] = useState<string | null>(null);
  const [chapterClassLevel, setChapterClassLevel] = useState(10);
  const [chapterCode, setChapterCode] = useState('');
  const [chapterDifficulty, setChapterDifficulty] = useState<AssessmentDifficulty>('medium');
  const [chapterQuestionType, setChapterQuestionType] = useState<AssessmentQuestionType>('MCQ');
  const [chapterQuestionCount, setChapterQuestionCount] = useState(10);
  const [generatedState, setGeneratedState] = useState<GeneratedAssessmentState | null>(() => loadStoredAssessment());
  const [addedQuestionIds, setAddedQuestionIds] = useState<Set<string>>(() => new Set());

  const chapters = useQuery({ queryKey: ['math-helper-chapters'], queryFn: fetchMathHelperChapters });
  const customPaper = useQuery({ queryKey: ['custom-question-paper'], queryFn: fetchCustomQuestionPaper });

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

  const chapterOptions = useMemo(
    () => (chapters.data ?? []).filter((chapter) => chapter.classLevel === chapterClassLevel),
    [chapters.data, chapterClassLevel],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!generatedState) {
      sessionStorage.removeItem(GENERATED_ASSESSMENT_KEY);
      return;
    }
    sessionStorage.setItem(GENERATED_ASSESSMENT_KEY, JSON.stringify(generatedState));
  }, [generatedState]);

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

  const startChapterTest = () => {
    if (!chapterCode) {
      setMessage('Choose a chapter before generating the chapter-wise test.');
      return;
    }
    chapterTest.mutate();
  };

  const deletePaper = () => {
    if (!customPaper.data?.questions.length || clearPaper.isPending) return;
    const confirmed = window.confirm('Delete this custom question paper and start fresh? This removes all saved questions from it.');
    if (confirmed) clearPaper.mutate();
  };

  const generatedAssessment = generatedState?.assessment;
  const generatedFocus = generatedAssessment?.revisionFocus.filter(Boolean) ?? [];
  const customPaperQuestions = customPaper.data?.questions ?? [];

  return (
    <div className="teacher-stack">
      <section className="teacher-panel teacher-stack">
        <div className="teacher-panel-header">
          <div>
            <div className="teacher-eyebrow">Test launchpad</div>
            <h2>Chapter-wise test and custom paper</h2>
          </div>
        </div>
        <div className="stitch-launchpad__grid">
          <button
            className="stitch-launch-card"
            onClick={() => setView('custom-paper')}
            type="button"
          >
            <div className="stitch-launch-card__title">
              <LibraryBig size={18} />
              Custom Question Paper
            </div>
            <div className="stitch-launch-card__copy">
              {`${customPaper.data?.questionCount ?? 0} saved questions from generated tests.`}
            </div>
            <div className="stitch-launch-card__cta">Open →</div>
          </button>

          <div className="stitch-launch-card stitch-test-config-card">
            <div className="stitch-launch-card__title">
              <BookOpenCheck size={18} />
              {chapterTest.isPending ? 'Preparing...' : 'Chapter-wise Test'}
            </div>
            <div className="stitch-launch-card__copy">Choose a DB chapter aligned to the selected class.</div>
            <div className="stitch-test-config-card__grid stitch-test-config-card__grid--chapter">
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
            <button
              className="stitch-launch-card__cta stitch-test-config-card__button"
              disabled={chapterTest.isPending || !chapterCode}
              onClick={startChapterTest}
              type="button"
            >
              Generate →
            </button>
          </div>
        </div>
        {message ? <div className="stitch-inline-note stitch-inline-note--warning">{message}</div> : null}
      </section>

      {view === 'generated' && generatedAssessment ? (
        <div className="stitch-generated-layout">
          <div className="stitch-generated-rail">
            <Card className="stitch-generated-summary">
              <CardHeader className="stitch-generated-summary__header">
                <div className="stitch-generated-summary__eyebrow">
                  <Sparkles size={14} />
                  <span>Assessment overview</span>
                </div>
                <CardTitle>{generatedAssessment.title}</CardTitle>
                <CardDescription>Review the generated set, then save the best questions into your custom paper.</CardDescription>
              </CardHeader>
              <CardContent className="stitch-generated-summary__content">
                <div className="stitch-generated-summary__stats">
                  <div className="stitch-generated-summary__stat">
                    <ListChecks size={16} />
                    <div>
                      <span>Questions</span>
                      <strong>{generatedAssessment.questionCount}</strong>
                    </div>
                  </div>
                  <div className="stitch-generated-summary__stat">
                    <Clock3 size={16} />
                    <div>
                      <span>Duration</span>
                      <strong>{`${generatedAssessment.durationMinutes} min`}</strong>
                    </div>
                  </div>
                  <div className="stitch-generated-summary__stat">
                    <BookOpenCheck size={16} />
                    <div>
                      <span>Class</span>
                      <strong>{generatedAssessment.classLevel ? `Class ${generatedAssessment.classLevel}` : 'Adaptive mix'}</strong>
                    </div>
                  </div>
                </div>

                <Separator />

                <div className="stitch-generated-summary__focus">
                  <div className="stitch-generated-summary__label">Revision focus</div>
                  {generatedFocus.length ? (
                    <div className="stitch-generated-summary__chips">
                      {generatedFocus.map((item) => (
                        <Badge key={item} variant="outline">{formatFocusLabel(item)}</Badge>
                      ))}
                    </div>
                  ) : (
                    <div className="stitch-empty-inline">No focus tags were returned for this paper.</div>
                  )}
                </div>

                <Separator />

                <div className="stitch-generated-summary__actions">
                  <Button onClick={() => setView('builder')} type="button">Worksheet builder</Button>
                  <Button onClick={() => setView('custom-paper')} type="button" variant="outline">Open custom paper</Button>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="stitch-generated-paper">
            <CardHeader className="stitch-generated-paper__header">
              <div>
                <div className="stitch-generated-paper__eyebrow">Question set</div>
                <CardTitle>{`${generatedAssessment.questionCount} questions`}</CardTitle>
                <CardDescription>Use Add to move selected questions into your custom paper.</CardDescription>
              </div>
              <Badge variant="secondary">Chapter test</Badge>
            </CardHeader>
            <Separator />
            <div className="stitch-generated-paper__scroll">
              <div className="stitch-generated-paper__list">
                {generatedAssessment.questions.map((question, index) => (
                  <Card className="stitch-generated-question" key={question.questionId || `${question.body}-${index}`}>
                    <CardContent className="stitch-generated-question__content">
                      <div className="stitch-generated-question__meta">
                        <Badge variant="accent">{`Q${index + 1}`}</Badge>
                        <Badge variant="outline">{formatQuestionType(question.questionType)}</Badge>
                        <Badge variant="outline">{formatDifficulty(question)}</Badge>
                        <span>{`~${Math.max(1, Math.ceil(question.estimatedTimeSec / 60))} min`}</span>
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
                      </div>

                      <div className="stitch-generated-question__body">
                        <MathText text={question.body} />
                      </div>

                      {question.options?.length ? (
                        <div className="stitch-generated-question__options">
                          {question.options.map((option, optionIndex) => (
                            <div className="stitch-generated-question__option" key={`${question.questionId}-${optionIndex}`}>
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
                ))}
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {view === 'custom-paper' ? (
        !customPaper.isLoading && customPaperQuestions.length === 0 ? (
          <section className="teacher-panel teacher-empty">
            <div className="teacher-eyebrow">Custom paper</div>
            <h2>No saved questions yet</h2>
            <p className="teacher-muted">Generate a chapter-wise test and use Add on the questions you want to keep.</p>
            <div className="teacher-inline-actions">
              <button className="teacher-button secondary" onClick={() => setView(generatedAssessment ? 'generated' : 'builder')} type="button">
                Back
              </button>
            </div>
          </section>
        ) : (
          <div className="stitch-generated-layout">
            <div className="stitch-generated-rail">
              <Card className="stitch-generated-summary">
                <CardHeader className="stitch-generated-summary__header">
                  <div className="stitch-generated-summary__eyebrow">
                    <LibraryBig size={14} />
                    <span>Saved paper</span>
                  </div>
                  <CardTitle>{customPaper.data?.title ?? 'Custom Question Paper'}</CardTitle>
                  <CardDescription>Build this paper question-by-question from generated tests.</CardDescription>
                </CardHeader>
                <CardContent className="stitch-generated-summary__content">
                  <div className="stitch-generated-summary__stats">
                    <div className="stitch-generated-summary__stat">
                      <ListChecks size={16} />
                      <div>
                        <span>Questions</span>
                        <strong>{customPaper.data?.questionCount ?? 0}</strong>
                      </div>
                    </div>
                    <div className="stitch-generated-summary__stat">
                      <Clock3 size={16} />
                      <div>
                        <span>Practice time</span>
                        <strong>{`${customPaper.data?.durationMinutes ?? 0} min`}</strong>
                      </div>
                    </div>
                  </div>

                  <Separator />

                  <div className="stitch-generated-summary__actions">
                    <Button onClick={() => setView(generatedAssessment ? 'generated' : 'builder')} type="button">
                      {generatedAssessment ? 'Back to generated test' : 'Back to worksheets'}
                    </Button>
                    <Button disabled={clearPaper.isPending} onClick={deletePaper} type="button" variant="destructive">
                      <Trash2 size={16} />
                      {clearPaper.isPending ? 'Deleting...' : 'Delete paper'}
                    </Button>
                  </div>
                  {clearPaper.isError ? <div className="stitch-inline-note stitch-inline-note--warning">Could not delete the paper. Try again.</div> : null}
                </CardContent>
              </Card>
            </div>

            <Card className="stitch-generated-paper">
              <CardHeader className="stitch-generated-paper__header">
                <div>
                  <div className="stitch-generated-paper__eyebrow">Question set</div>
                  <CardTitle>{customPaper.isLoading ? 'Loading...' : `${customPaperQuestions.length} questions`}</CardTitle>
                  <CardDescription>Saved permanently to this teacher account.</CardDescription>
                </div>
                <Badge variant="secondary">Custom</Badge>
              </CardHeader>
              <Separator />
              <div className="stitch-generated-paper__scroll">
                <div className="stitch-generated-paper__list">
                  {customPaperQuestions.map((item, index) => {
                    const question = item.question;
                    return (
                      <Card className="stitch-generated-question" key={item.id}>
                        <CardContent className="stitch-generated-question__content">
                          <div className="stitch-generated-question__meta">
                            <Badge variant="accent">{`Q${index + 1}`}</Badge>
                            <Badge variant="outline">{formatQuestionType(question.questionType)}</Badge>
                            <Badge variant="outline">{formatDifficulty(question)}</Badge>
                            {item.sourceAssessment ? <Badge variant="secondary">{item.sourceAssessment}</Badge> : null}
                            <span>{`~${Math.max(1, Math.ceil((question.estimatedTimeSec ?? 120) / 60))} min`}</span>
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
          </div>
        )
      ) : null}

      {view !== 'builder' ? null : (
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
      )}

      {worksheets.isError ? <TeacherErrorState error={worksheets.error} title="Worksheets could not load" /> : null}

      {view !== 'builder' ? null : (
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
      )}
    </div>
  );
}
