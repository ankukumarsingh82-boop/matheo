import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { BookOpenCheck, Camera, Check, ChevronDown, Clock3, FileUp, Images, LibraryBig, ListChecks, Pencil, Plus, Sparkles, Trash2, X, Zap } from 'lucide-react';
import MathText from '../MathText';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Separator } from '../ui/separator';
import TeacherScrollFrame from './TeacherScrollFrame';
import {
  createClassWorksheet,
  fetchClassWorksheets,
  generateClassWorksheet,
  quickGenerateWorksheet,
  uploadAndExtractWorksheet,
  type WorksheetDraft,
  type WorksheetQuestion,
} from '../../lib/queries';
import { formatWorksheetApiError } from '../../lib/corrector/extract-stream';
import {
  addQuestionToCustomPaper,
  clearCustomQuestionPaper,
  editAssessmentQuestion,
  fetchCustomQuestionPaper,
  fetchMathHelperChapters,
  generateChapterTest,
  type AssessmentDifficulty,
  type AssessmentQuestionType,
  type MathHelperAssessmentQuestion,
  type MathHelperAssessmentResponse,
} from '../../lib/mathHelper';
import {
  DEFAULT_QUICK_SECTIONS,
  defaultQuickSectionsForSubject,
  type QuickDifficulty,
  type QuickWorksheetSection,
} from '../../lib/worksheet/section-presets';
import WorksheetDetailView from './worksheet/WorksheetDetailView';
import WorksheetLibraryPanel from './worksheet/WorksheetLibraryPanel';
import { buildQuickWorksheetTitle } from '../../lib/worksheet/worksheet-title';
import { isLocalQuestionDumpEnabled } from '../../lib/worksheet/local-dump';
import SectionsStep from './worksheet/SectionsStep';
import TopicsStep, { type QuickTopicsState } from './worksheet/TopicsStep';
import WorksheetWizardShell from './worksheet/WorksheetWizardShell';
import CustomSelectFlow from './worksheet/CustomSelectFlow';
import { canonicalSubject, kbSubject } from '../../lib/subject';

const GENERATED_ASSESSMENT_KEY = 'vedora.teacher.generated-assessment';
const QUICK_WIZARD_KEY = 'vedora.teacher.quick-wizard';
const classLevels = [7, 8, 9, 10, 11, 12] as const;
const countOptions = [5, 10, 15, 20, 25, 30, 40] as const;

const SOURCE_OPTIONS = [
  { value: 'NCERT', label: 'NCERT' },
  { value: 'NCERT_EXEMPLAR', label: 'NCERT Exemplar' },
  { value: 'RD_SHARMA', label: 'RD Sharma' },
  { value: 'RS_AGARWAL', label: 'RS Agarwal' },
  { value: 'TEACHER_FREEFORM', label: 'Freeform' },
];

type TeacherWorksheetView =
  | 'launchpad'
  | 'legacy'
  | 'upload'
  | 'generated'
  | 'custom-paper'
  | 'quick-topics'
  | 'quick-sections'
  | 'quick-detail'
  | 'custom-browse';

type GeneratedAssessmentState = {
  assessment: MathHelperAssessmentResponse;
  source: 'chapter';
};

type PendingWorksheetDraft = {
  localId: string;
  title: string;
  sourceKind: string;
  questionCount: number;
  bookLabel?: string | null;
  chapterLabel?: string | null;
  exerciseLabel?: string | null;
  status: 'saving' | 'generating' | 'failed';
  retryKind: 'build' | 'upload' | 'generated' | 'custom';
  errorMessage?: string;
  progressMessage?: string;
  uploadFiles?: File[];
  uploadTitle?: string;
  payload?: {
    title?: string;
    sourceKind?: string;
    gradeLevel?: string | null;
    bookLabel?: string;
    chapterLabel?: string;
    exerciseLabel?: string;
    questionRefs?: string;
    pastedText?: string;
    questions?: WorksheetQuestion[];
  };
};

type WorksheetUploadPage = {
  id: string;
  file: File;
  previewUrl: string | null;
};

const MAX_WORKSHEET_UPLOAD_PAGES = 20;

function backendMessage(error: any) {
  if (typeof error?.response?.data === 'string' && error.response.data.trim()) {
    return formatWorksheetApiError(error.response.data.trim(), error?.response?.status);
  }
  const message = error?.response?.data?.error?.message
    ?? error?.response?.data?.message
    ?? error?.message
    ?? 'backend error';
  const text = typeof message === 'string' ? message.replace(/^Solver failed:\s*/i, '') : String(message);
  return formatWorksheetApiError(text, error?.response?.status);
}

function formatExtractionError(message: string) {
  const cleaned = message.replace(/^LLM_PROVIDER_NOT_CONFIGURED:\s*/i, '').trim();
  if (/deserialize cloned data/i.test(message)) {
    return 'Scanned PDF rendering failed locally. Retry the upload — the backend now uses the corrector service instead.';
  }
  if (/corrector service is running|port 8030/i.test(message)) {
    return cleaned;
  }
  if (/LLM_PROVIDER_NOT_CONFIGURED|AZURE_OPENAI_NOT_CONFIGURED|scanned|little readable text/i.test(message)) {
    return cleaned || 'Question extraction needs Azure OpenAI. Add AZURE_OPENAI_API_KEY and AZURE_OPENAI_INSTANCE to .env, then restart the backend.';
  }
  return cleaned;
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
    marks: 5,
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

function loadQuickWizardState(storageKey: string): {
  topics: QuickTopicsState;
  sections: QuickWorksheetSection[];
  difficulty?: QuickDifficulty;
} | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(storageKey);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function createPendingDraftId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function estimateQuestionCount(questionRefs: string, pastedText: string) {
  const refs = questionRefs.split(/[\n,]+/).map((value) => value.trim()).filter(Boolean);
  if (refs.length) return refs.length;
  const pastedBlocks = pastedText.split(/\n\s*\n/).map((value) => value.trim()).filter(Boolean);
  if (pastedBlocks.length > 1) return pastedBlocks.length;
  return pastedText.trim() ? 1 : 0;
}

function WorksheetSubviewShell({
  title,
  eyebrow,
  description,
  onBack,
  children,
}: {
  title: string;
  eyebrow: string;
  description?: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <section className="teacher-panel teacher-stack teacher-worksheet-subview">
      <div className="teacher-worksheet-subview__head">
        <button className="teacher-button secondary" onClick={onBack} type="button">
          ← Back
        </button>
        <div>
          <div className="teacher-eyebrow">{eyebrow}</div>
          <h2>{title}</h2>
          {description ? <p className="teacher-muted">{description}</p> : null}
        </div>
      </div>
      {children}
    </section>
  );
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
  subject,
}: {
  classId: string;
  gradeLevel?: string | null;
  subject?: string | null;
}) {
  const qc = useQueryClient();
  const defaultClassLevel = gradeLevelToNumber(gradeLevel);
  const lockedClassLevel = String(defaultClassLevel);
  const lockedKbSubject = kbSubject(subject);
  const isMathClass = canonicalSubject(subject) === 'math';
  const storageKey = useMemo(() => `${GENERATED_ASSESSMENT_KEY}.${classId}`, [classId]);
  const quickWizardKey = useMemo(() => `${QUICK_WIZARD_KEY}.${classId}`, [classId]);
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
  const [uploadPdf, setUploadPdf] = useState<File | null>(null);
  const [uploadPages, setUploadPages] = useState<WorksheetUploadPage[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const retakePageIdRef = useRef<string | null>(null);
  const retakeInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingDrafts, setPendingDrafts] = useState<PendingWorksheetDraft[]>([]);
  const uploadProgressRef = useRef<string | undefined>(undefined);
  const initialQuick = loadQuickWizardState(quickWizardKey);
  const [quickTopics, setQuickTopics] = useState<QuickTopicsState>(() => {
    const base = initialQuick?.topics;
    const legacySelections = (base as QuickTopicsState | undefined)?.chapterSelections;
    const storedMatches =
      base?.classLevel === lockedClassLevel && base?.subject === lockedKbSubject;
    return {
      classLevel: lockedClassLevel,
      subject: lockedKbSubject,
      difficulty: base?.difficulty ?? initialQuick?.difficulty ?? 'medium',
      chapterSelections: storedMatches ? legacySelections ?? [] : [],
      bookTitle: storedMatches ? base?.bookTitle ?? '' : '',
      dumpAllNewIngest: Boolean(base?.dumpAllNewIngest) && isLocalQuestionDumpEnabled(),
    };
  });
  const [quickSections, setQuickSections] = useState<QuickWorksheetSection[]>(() => {
    const base = initialQuick?.topics;
    const storedMatches =
      base?.classLevel === lockedClassLevel && base?.subject === lockedKbSubject;
    const stored = storedMatches ? initialQuick?.sections : undefined;
    if (stored?.length) {
      const staleMathDefault =
        (lockedKbSubject === 'Science' || lockedKbSubject === 'Physics') &&
        stored.length === DEFAULT_QUICK_SECTIONS.length &&
        stored.every(
          (section, index) =>
            section.questionType === DEFAULT_QUICK_SECTIONS[index]?.questionType &&
            section.questionCount === DEFAULT_QUICK_SECTIONS[index]?.questionCount,
        );
      if (!staleMathDefault) return stored;
    }
    return defaultQuickSectionsForSubject(lockedKbSubject);
  });
  const [quickDetailWorksheet, setQuickDetailWorksheet] = useState<WorksheetDraft | null>(null);
  const [quickGenerateError, setQuickGenerateError] = useState<string | null>(null);

  useEffect(() => {
    setQuickTopics((current) => {
      if (current.classLevel === lockedClassLevel && current.subject === lockedKbSubject) {
        return current;
      }
      return {
        ...current,
        classLevel: lockedClassLevel,
        subject: lockedKbSubject,
        chapterSelections: [],
        bookTitle: '',
      };
    });
  }, [lockedClassLevel, lockedKbSubject]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    sessionStorage.setItem(quickWizardKey, JSON.stringify({
      topics: quickTopics,
      sections: quickSections,
    }));
  }, [quickSections, quickTopics, quickWizardKey]);

  const chapters = useQuery({
    queryKey: ['math-helper-chapters'],
    queryFn: fetchMathHelperChapters,
    enabled: isMathClass,
  });
  const customPaper = useQuery({ queryKey: ['custom-question-paper'], queryFn: fetchCustomQuestionPaper });
  const worksheets = useQuery({
    queryKey: ['class-worksheets', classId],
    queryFn: () => fetchClassWorksheets(classId),
  });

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

  const addPendingDraft = (draft: PendingWorksheetDraft) => {
    setPendingDrafts((current) => [draft, ...current.filter((item) => item.localId !== draft.localId)]);
  };

  const updatePendingDraft = (localId: string | undefined, updater: (draft: PendingWorksheetDraft) => PendingWorksheetDraft) => {
    if (!localId) return;
    setPendingDrafts((current) => current.map((draft) => (draft.localId === localId ? updater(draft) : draft)));
  };

  const removePendingDraft = (localId: string | undefined) => {
    if (!localId) return;
    setPendingDrafts((current) => current.filter((draft) => draft.localId !== localId));
  };

  const buildFromSource = useMutation({
    mutationFn: (payload?: PendingWorksheetDraft['payload']) => generateClassWorksheet(classId, {
      title: payload?.title ?? (title || undefined),
      sourceKind: payload?.sourceKind ?? sourceKind,
      gradeLevel: payload?.gradeLevel ?? gradeLevel ?? undefined,
      subject: canonicalSubject(subject),
      bookLabel: payload?.bookLabel ?? (bookLabel || undefined),
      chapterLabel: payload?.chapterLabel ?? (chapterLabel || undefined),
      exerciseLabel: payload?.exerciseLabel ?? (exerciseLabel || undefined),
      questionRefs: payload?.questionRefs ?? (questionRefs || undefined),
      pastedText: payload?.pastedText ?? (pastedText || undefined),
    }),
    onMutate: (payload) => {
      const localId = createPendingDraftId('worksheet-build');
      addPendingDraft({
        localId,
        title: payload?.title ?? title ?? (chapterLabel || 'Worksheet draft'),
        sourceKind: payload?.sourceKind ?? sourceKind,
        bookLabel: payload?.bookLabel ?? (bookLabel || null),
        chapterLabel: payload?.chapterLabel ?? (chapterLabel || null),
        exerciseLabel: payload?.exerciseLabel ?? (exerciseLabel || null),
        questionCount: estimateQuestionCount(payload?.questionRefs ?? questionRefs, payload?.pastedText ?? pastedText),
        status: 'generating',
        retryKind: 'build',
        payload: payload ?? {
          title: title || undefined,
          sourceKind,
          gradeLevel: gradeLevel ?? undefined,
          bookLabel: bookLabel || undefined,
          chapterLabel: chapterLabel || undefined,
          exerciseLabel: exerciseLabel || undefined,
          questionRefs: questionRefs || undefined,
          pastedText: pastedText || undefined,
        },
      });
      return { localId };
    },
    onSuccess: async (worksheet, _variables, context) => {
      setTitle('');
      setQuestionRefs('');
      setPastedText('');
      removePendingDraft(context?.localId);
      setQuickDetailWorksheet(worksheet);
      setView('quick-detail');
      await invalidateWorksheets();
    },
    onError: (error: any, _variables, context) => {
      updatePendingDraft(context?.localId, (draft) => ({
        ...draft,
        status: 'failed',
        errorMessage: backendMessage(error),
      }));
      setMessage(`Could not create worksheet draft: ${backendMessage(error)}`);
    },
  });

  const uploadWorksheet = useMutation({
    mutationFn: (input?: { files?: File[]; title?: string }) => {
      const formData = new FormData();
      const nextFiles = input?.files?.length
        ? input.files
        : uploadPdf
          ? [uploadPdf]
          : uploadPages.map((page) => page.file);
      const nextTitle = input?.title ?? uploadTitle.trim();
      nextFiles.forEach((file) => formData.append('files', file));
      if (nextTitle.trim()) formData.set('title', nextTitle.trim());
      formData.set('sourceKind', 'TEACHER_UPLOAD');
      if (gradeLevel) formData.set('gradeLevel', gradeLevel);
      formData.set('subject', canonicalSubject(subject));
      return uploadAndExtractWorksheet(classId, formData, {
        onProgress: (message) => {
          setMessage(message);
          updatePendingDraft(uploadProgressRef.current, (draft) => ({
            ...draft,
            progressMessage: message,
            errorMessage: message,
          }));
        },
      });
    },
    onMutate: (input) => {
      const nextFiles = input?.files?.length
        ? input.files
        : uploadPdf
          ? [uploadPdf]
          : uploadPages.map((page) => page.file);
      const localId = createPendingDraftId('worksheet-upload');
      uploadProgressRef.current = localId;
      addPendingDraft({
        localId,
        title: input?.title ?? (uploadTitle.trim() || nextFiles[0]?.name?.replace(/\.[^/.]+$/, '') || 'Uploaded worksheet'),
        sourceKind: 'TEACHER_UPLOAD',
        questionCount: 0,
        status: 'saving',
        retryKind: 'upload',
        uploadFiles: nextFiles,
        uploadTitle: input?.title ?? uploadTitle.trim(),
        progressMessage: nextFiles.length > 1 ? `Uploading ${nextFiles.length} pages…` : 'Uploading file…',
        errorMessage: 'Extracting questions from your file…',
      });
      return { localId };
    },
    onSuccess: async (worksheet, _variables, context) => {
      uploadProgressRef.current = undefined;
      setUploadTitle('');
      setUploadPdf(null);
      setUploadPages((current) => {
        current.forEach((page) => {
          if (page.previewUrl) URL.revokeObjectURL(page.previewUrl);
        });
        return [];
      });
      setUploadError(null);
      removePendingDraft(context?.localId);
      const metadata = (worksheet.metadata ?? {}) as Record<string, unknown>;
      if (metadata.extractionError) {
        setMessage(`Uploaded file saved, but extraction failed: ${formatExtractionError(String(metadata.extractionError))}`);
        setView('launchpad');
      } else if (metadata.mode === 'upload' && worksheet.questions.length > 0) {
        setMessage('Worksheet extracted and ready to view.');
        setQuickDetailWorksheet(worksheet);
        setView('quick-detail');
      } else {
        setMessage('Uploaded worksheet ready to review.');
        setQuickDetailWorksheet(worksheet);
        setView('quick-detail');
      }
      await invalidateWorksheets();
    },
    onError: (error: any, _variables, context) => {
      uploadProgressRef.current = undefined;
      updatePendingDraft(context?.localId, (draft) => ({
        ...draft,
        status: 'failed',
        errorMessage: backendMessage(error),
      }));
      setMessage(`Could not upload worksheet: ${backendMessage(error)}`);
    },
  });

  const saveGeneratedAsDraft = useMutation({
    mutationFn: (questions?: WorksheetQuestion[]) => {
      if (!generatedAssessment) throw new Error('Generate a paper first.');
      return createClassWorksheet(classId, {
        title: generatedAssessment.title,
        sourceKind: 'TEACHER_FREEFORM',
        gradeLevel: generatedAssessment.classLevel ? `CLASS_${generatedAssessment.classLevel}` : gradeLevel ?? undefined,
        subject: canonicalSubject(subject),
        bookLabel: 'Chapter-wise test',
        chapterLabel: generatedAssessment.chapterCode ?? (chapterCode || undefined),
        instructions: 'Solve all questions carefully and show complete working.',
        questions: questions ?? generatedAssessment.questions.map(assessmentQuestionToWorksheetQuestion),
      });
    },
    onMutate: (questions) => {
      if (!generatedAssessment) return {};
      const localId = createPendingDraftId('worksheet-generated');
      addPendingDraft({
        localId,
        title: generatedAssessment.title,
        sourceKind: 'TEACHER_FREEFORM',
        bookLabel: 'Chapter-wise test',
        chapterLabel: generatedAssessment.chapterCode ?? (chapterCode || null),
        questionCount: questions?.length ?? generatedAssessment.questions.length,
        status: 'saving',
        retryKind: 'generated',
        payload: {
          title: generatedAssessment.title,
          sourceKind: 'TEACHER_FREEFORM',
          gradeLevel: generatedAssessment.classLevel ? `CLASS_${generatedAssessment.classLevel}` : gradeLevel ?? undefined,
          bookLabel: 'Chapter-wise test',
          chapterLabel: generatedAssessment.chapterCode ?? (chapterCode || undefined),
          questions: questions ?? generatedAssessment.questions.map(assessmentQuestionToWorksheetQuestion),
        },
      });
      return { localId };
    },
    onSuccess: async (worksheet, _variables, context) => {
      removePendingDraft(context?.localId);
      setQuickDetailWorksheet(worksheet);
      setView('quick-detail');
      await invalidateWorksheets();
    },
    onError: (error: any, _variables, context) => {
      updatePendingDraft(context?.localId, (draft) => ({
        ...draft,
        status: 'failed',
        errorMessage: backendMessage(error),
      }));
      setMessage(`Could not save generated paper as draft: ${backendMessage(error)}`);
    },
  });

  const saveCustomAsDraft = useMutation({
    mutationFn: (questions?: WorksheetQuestion[]) => {
      if (!customPaperQuestions.length) throw new Error('Custom paper has no questions.');
      return createClassWorksheet(classId, {
        title: customPaper.data?.title ?? 'Custom Question Paper',
        sourceKind: 'TEACHER_FREEFORM',
        gradeLevel: gradeLevel ?? undefined,
        subject: canonicalSubject(subject),
        bookLabel: 'Custom paper',
        instructions: 'Solve all questions carefully and show complete working.',
        questions: questions ?? customPaperQuestions.map((item, index) => assessmentQuestionToWorksheetQuestion(item.question, index)),
      });
    },
    onMutate: (questions) => {
      const localId = createPendingDraftId('worksheet-custom');
      addPendingDraft({
        localId,
        title: customPaper.data?.title ?? 'Custom Question Paper',
        sourceKind: 'TEACHER_FREEFORM',
        bookLabel: 'Custom paper',
        questionCount: questions?.length ?? customPaperQuestions.length,
        status: 'saving',
        retryKind: 'custom',
        payload: {
          title: customPaper.data?.title ?? 'Custom Question Paper',
          sourceKind: 'TEACHER_FREEFORM',
          gradeLevel: gradeLevel ?? undefined,
          bookLabel: 'Custom paper',
          questions: questions ?? customPaperQuestions.map((item, index) => assessmentQuestionToWorksheetQuestion(item.question, index)),
        },
      });
      return { localId };
    },
    onSuccess: async (worksheet, _variables, context) => {
      removePendingDraft(context?.localId);
      setQuickDetailWorksheet(worksheet);
      setView('quick-detail');
      await invalidateWorksheets();
    },
    onError: (error: any, _variables, context) => {
      updatePendingDraft(context?.localId, (draft) => ({
        ...draft,
        status: 'failed',
        errorMessage: backendMessage(error),
      }));
      setMessage(`Could not save custom paper as draft: ${backendMessage(error)}`);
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

  const editQuestion = useMutation({
    mutationFn: ({ question, instruction }: { question: MathHelperAssessmentQuestion; instruction: string }) =>
      editAssessmentQuestion({ question, instruction }),
    onSuccess: (updatedQuestion, variables) => {
      setGeneratedState((current) => {
        if (!current) return current;
        const questions = current.assessment.questions.map((question) =>
          question.questionId === variables.question.questionId ? updatedQuestion : question,
        );
        return {
          ...current,
          assessment: {
            ...current.assessment,
            questions,
          },
        };
      });
      setMessage('Question updated.');
    },
    onError: (error: any) => {
      setMessage(`Could not edit question: ${backendMessage(error)}`);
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

  const quickGenerate = useMutation({
    mutationFn: () => quickGenerateWorksheet(classId, {
      documentId: quickTopics.chapterSelections[0]?.documentId,
      classLevel: quickTopics.classLevel,
      subject: quickTopics.subject,
      chapterSelections: quickTopics.chapterSelections.map((chapter) => ({
        ...(chapter.canonicalChapterId
          ? {
              canonicalChapterId: chapter.canonicalChapterId,
              chapterNumber: chapter.chapterNumber,
              title: chapter.title,
            }
          : {
              documentId: chapter.documentId!,
              chapterNumber: chapter.chapterNumber,
              title: chapter.title,
            }),
      })),
      chapterNumbers: quickTopics.chapterSelections.map((chapter) => chapter.chapterNumber),
      difficulty: quickTopics.difficulty,
      sections: quickSections,
      bookTitle: quickTopics.bookTitle,
      title: buildQuickWorksheetTitle(quickTopics.chapterSelections),
      ...(quickTopics.dumpAllNewIngest && isLocalQuestionDumpEnabled()
        ? { dumpAllNewIngest: true }
        : {}),
    }),
    onSuccess: async (worksheet) => {
      setQuickGenerateError(null);
      setMessage(null);
      setQuickDetailWorksheet(worksheet);
      setView('quick-detail');
      await invalidateWorksheets();
      const validation = (worksheet.metadata as Record<string, unknown> | null)?.validation as
        | { warnings?: string[] }
        | undefined;
      if (validation?.warnings?.length) {
        setMessage('Worksheet created with some gaps — see availability notes on the worksheet page.');
      } else if (!worksheet.questions.length) {
        setMessage('Worksheet created, but no questions were available for the selected chapters and types.');
      } else {
        setMessage('Quick worksheet generated.');
      }
    },
    onError: (error: any) => {
      const text = backendMessage(error);
      setQuickGenerateError(text);
      setMessage(`Quick generate failed: ${text}`);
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
    buildFromSource.mutate(undefined);
  };

  const submitUpload = (event: FormEvent) => {
    event.preventDefault();
    const files = uploadPdf ? [uploadPdf] : uploadPages.map((page) => page.file);
    if (!files.length) {
      setMessage('Choose a PDF or add photos before uploading a worksheet.');
      return;
    }
    uploadWorksheet.mutate({ files });
  };

  const validateUploadFile = (file: File) => {
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) return 'Upload a PDF or image (JPG, PNG, WEBP).';
    if (file.size > 24 * 1024 * 1024) return 'Each file must be 24 MB or smaller.';
    return '';
  };

  const onPdfChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file) return;
    const error = validateUploadFile(file);
    if (error) {
      setUploadError(error);
      return;
    }
    setUploadError(null);
    setUploadPdf(file);
    setUploadPages((current) => {
      current.forEach((page) => {
        if (page.previewUrl) URL.revokeObjectURL(page.previewUrl);
      });
      return [];
    });
  };

  const addUploadPhotos = (selected: File[]) => {
    if (!selected.length) return;
    for (const file of selected) {
      const error = validateUploadFile(file);
      if (error) {
        setUploadError(error);
        return;
      }
      if (!file.type.startsWith('image/')) {
        setUploadError('Choose photos for multi-page upload. Use Upload PDF for a single PDF.');
        return;
      }
    }

    setUploadPages((current) => {
      const remaining = MAX_WORKSHEET_UPLOAD_PAGES - current.length;
      if (remaining <= 0) {
        setUploadError(`You can add up to ${MAX_WORKSHEET_UPLOAD_PAGES} photos.`);
        return current;
      }
      if (selected.length > remaining) {
        setUploadError(`Only ${remaining} more photo${remaining === 1 ? '' : 's'} can be added.`);
      } else {
        setUploadError(null);
      }
      const nextPages = selected.slice(0, remaining).map((file) => ({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      return [...current, ...nextPages];
    });
    setUploadPdf(null);
  };

  const onPhotoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = '';
    addUploadPhotos(selected);
  };

  const removeUploadPage = (id: string) => {
    setUploadPages((current) => {
      const target = current.find((page) => page.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return current.filter((page) => page.id !== id);
    });
  };

  const startRetakePage = (id: string) => {
    retakePageIdRef.current = id;
    retakeInputRef.current?.click();
  };

  const onRetakeChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    const pageId = retakePageIdRef.current;
    event.target.value = '';
    retakePageIdRef.current = null;
    if (!file || !pageId) return;
    const error = validateUploadFile(file);
    if (error || !file.type.startsWith('image/')) {
      setUploadError(error || 'Retake must be a photo.');
      return;
    }
    setUploadError(null);
    setUploadPages((current) => current.map((page) => {
      if (page.id !== pageId) return page;
      if (page.previewUrl) URL.revokeObjectURL(page.previewUrl);
      return {
        ...page,
        file,
        previewUrl: URL.createObjectURL(file),
      };
    }));
  };

  const deletePaper = () => {
    if (!customPaperQuestions.length || clearPaper.isPending) return;
    const confirmed = window.confirm('Delete this custom question paper and start fresh? This removes all saved questions from it.');
    if (confirmed) clearPaper.mutate();
  };

  const openWorksheetDetail = (worksheet: WorksheetDraft) => {
    setQuickDetailWorksheet(worksheet);
    setView('quick-detail');
    setMessage(null);
  };

  const retryPendingDraft = (draft: PendingWorksheetDraft) => {
    if (draft.retryKind === 'build') {
      buildFromSource.mutate(draft.payload);
      removePendingDraft(draft.localId);
      return;
    }
    if (draft.retryKind === 'upload') {
      uploadWorksheet.mutate({ files: draft.uploadFiles ?? [], title: draft.uploadTitle });
      removePendingDraft(draft.localId);
      return;
    }
    if (draft.retryKind === 'generated') {
      saveGeneratedAsDraft.mutate(draft.payload?.questions);
      removePendingDraft(draft.localId);
      return;
    }
    saveCustomAsDraft.mutate(draft.payload?.questions);
    removePendingDraft(draft.localId);
  };

  const showWorksheetLibrary = view === 'launchpad' || view === 'legacy' || view === 'upload';

  return (
    <div className="teacher-stack teacher-worksheet-runtime">
      <div className="teacher-worksheet-page-layout">
        {view === 'launchpad' ? (
        <section className="teacher-worksheet-create-row">
          <div className="teacher-worksheet-mode-grid">
            <button className="teacher-worksheet-mode-card" onClick={() => setView('quick-topics')} type="button">
              <span className="teacher-worksheet-mode-card__icon teacher-worksheet-mode-card__icon--quick">
                <Zap size={22} />
              </span>
              <strong>Quick Generate</strong>
              <span className="teacher-muted">Topics → sections wizard from curated KB questions.</span>
            </button>

            <button className="teacher-worksheet-mode-card" onClick={() => setView('upload')} type="button">
              <span className="teacher-worksheet-mode-card__icon teacher-worksheet-mode-card__icon--upload">
                <Camera size={22} />
              </span>
              <strong>Upload worksheet</strong>
              <span className="teacher-muted">Upload one PDF, or take multiple photos of each page.</span>
            </button>

            <button className="teacher-worksheet-mode-card" onClick={() => setView('custom-browse')} type="button">
              <span className="teacher-worksheet-mode-card__icon teacher-worksheet-mode-card__icon--custom">
                <ListChecks size={22} />
              </span>
              <strong>Custom Question Selection</strong>
              <span className="teacher-muted">Browse the bank and pick the exact questions for your worksheet.</span>
            </button>
          </div>
          {message ? <div className="stitch-inline-note stitch-inline-note--warning">{message}</div> : null}
        </section>
        ) : null}

        {view === 'legacy' ? (
        <WorksheetSubviewShell
          description="Chapter-wise tests, pasted questions, and your custom question paper."
          eyebrow="Classic worksheet tools"
          onBack={() => setView('launchpad')}
          title="Generate, build, or upload"
        >
          <div className="teacher-row teacher-row-wrap">
            <button className="teacher-button secondary" onClick={() => setView('custom-paper')} type="button">
              <LibraryBig size={16} />
              Custom paper ({customPaper.data?.questionCount ?? 0})
            </button>
          </div>

          <div className="teacher-worksheet-tool-grid">
            {isMathClass ? (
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
            ) : null}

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
                  {buildFromSource.isPending ? 'Creating...' : 'Create worksheet'}
                </button>
              </form>
            </section>
          </div>
          {isMathClass && chapters.isError ? <div className="stitch-inline-note stitch-inline-note--warning">Could not load chapters.</div> : null}
          {message ? <div className="stitch-inline-note stitch-inline-note--warning">{message}</div> : null}
        </WorksheetSubviewShell>
        ) : null}

        {view === 'upload' ? (
        <WorksheetSubviewShell
          description="Upload one PDF, or take photos of each page. Retake any unclear page before extracting."
          eyebrow="Self upload"
          onBack={() => setView('launchpad')}
          title="Upload worksheet"
        >
          <section className="teacher-subpanel teacher-stack teacher-worksheet-upload-panel">
            <form className="teacher-form teacher-stack" onSubmit={submitUpload}>
              <label className="teacher-form-field">
                <span>Title (optional)</span>
                <input value={uploadTitle} onChange={(event) => setUploadTitle(event.target.value)} placeholder="Worksheet title" />
              </label>
              <label className="teacher-form-field">
                <span>Photo or PDF</span>
                <div className="teacher-grade-assist-candidate__uploads">
                  <label className="teacher-upload-chip">
                    <FileUp size={14} />
                    Upload PDF
                    <input
                      accept="application/pdf,.pdf"
                      hidden
                      onChange={onPdfChange}
                      type="file"
                    />
                  </label>
                  <label className="teacher-upload-chip">
                    <Camera size={14} />
                    Take photo
                    <input
                      accept="image/*"
                      capture="environment"
                      hidden
                      onChange={onPhotoChange}
                      type="file"
                    />
                  </label>
                  <label className="teacher-upload-chip">
                    <Images size={14} />
                    Choose photos
                    <input
                      accept="image/*"
                      hidden
                      multiple
                      onChange={onPhotoChange}
                      type="file"
                    />
                  </label>
                </div>
              </label>
              <input
                accept="image/*"
                capture="environment"
                hidden
                onChange={onRetakeChange}
                ref={retakeInputRef}
                type="file"
              />
              {uploadPdf ? (
                <ul className="teacher-grade-assist-candidate__files">
                  <li>
                    <span>{uploadPdf.name}</span>
                    <button
                      aria-label="Remove PDF"
                      onClick={() => setUploadPdf(null)}
                      type="button"
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                </ul>
              ) : null}
              {uploadPages.length ? (
                <ul className="teacher-grade-assist-candidate__files teacher-worksheet-upload-pages">
                  {uploadPages.map((page, index) => (
                    <li key={page.id}>
                      <div className="teacher-worksheet-upload-page">
                        {page.previewUrl ? (
                          <img alt={`Page ${index + 1}`} src={page.previewUrl} />
                        ) : null}
                        <span>{`Page ${index + 1}`}</span>
                      </div>
                      <div className="teacher-inline-actions">
                        <button onClick={() => startRetakePage(page.id)} type="button">
                          Retake
                        </button>
                        <button aria-label={`Remove page ${index + 1}`} onClick={() => removeUploadPage(page.id)} type="button">
                          <X size={12} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
              {!uploadPdf && !uploadPages.length ? (
                <p className="teacher-muted">
                  Upload one PDF, or take / choose multiple photos — one per page. Retake any page that is unclear.
                </p>
              ) : null}
              {uploadError ? <p className="teacher-error">{uploadError}</p> : null}
              <button
                className="teacher-button"
                disabled={uploadWorksheet.isPending || (!uploadPdf && !uploadPages.length)}
                type="submit"
              >
                <FileUp size={16} />
                {uploadWorksheet.isPending ? 'Extracting questions…' : 'Upload & extract'}
              </button>
            </form>
          </section>
          {message ? <div className="stitch-inline-note stitch-inline-note--warning">{message}</div> : null}
        </WorksheetSubviewShell>
        ) : null}

        {showWorksheetLibrary ? (
          <WorksheetLibraryPanel
            isLoading={worksheets.isLoading}
            onOpen={openWorksheetDetail}
            worksheets={worksheets.data ?? []}
          />
        ) : null}
      </div>

      {view === 'generated' && generatedAssessment ? (
        <GeneratedPaperView
          addQuestion={addQuestion}
          addedQuestionIds={addedQuestionIds}
          assessment={generatedAssessment}
          focus={generatedFocus}
          onBack={() => setView('legacy')}
          onEditQuestion={(question, instruction) => editQuestion.mutateAsync({ question, instruction })}
          onOpenCustomPaper={() => setView('custom-paper')}
          onSaveDraft={() => saveGeneratedAsDraft.mutate(undefined)}
          questionEditPending={editQuestion.isPending}
          saveDraftPending={saveGeneratedAsDraft.isPending}
        />
      ) : null}

      {view === 'custom-paper' ? (
        <CustomPaperView
          clearPaper={clearPaper}
          isLoading={customPaper.isLoading}
          onBack={() => setView(generatedAssessment ? 'generated' : 'legacy')}
          onDelete={deletePaper}
          onSaveDraft={() => saveCustomAsDraft.mutate(undefined)}
          paper={customPaper.data ?? null}
          questions={customPaperQuestions}
          saveDraftPending={saveCustomAsDraft.isPending}
        />
      ) : null}

      {view === 'quick-topics' ? (
        <WorksheetWizardShell
          classLevel={quickTopics.classLevel}
          level={quickTopics.difficulty}
          onBack={() => setView('launchpad')}
          step={1}
          subject={quickTopics.subject}
        >
          <TopicsStep
            classId={classId}
            onChange={setQuickTopics}
            onContinue={() => setView('quick-sections')}
            value={quickTopics}
          />
        </WorksheetWizardShell>
      ) : null}

      {view === 'quick-sections' ? (
        <WorksheetWizardShell
          classLevel={quickTopics.classLevel}
          footer={null}
          level={quickTopics.difficulty}
          onBack={() => {
            setQuickGenerateError(null);
            setView('quick-topics');
          }}
          step={2}
          subject={quickTopics.subject}
        >
          <SectionsStep
            classId={classId}
            classLevel={quickTopics.classLevel}
            dumpAllNewIngest={Boolean(quickTopics.dumpAllNewIngest) && isLocalQuestionDumpEnabled()}
            error={quickGenerateError}
            generating={quickGenerate.isPending}
            onGenerate={() => quickGenerate.mutate()}
            onSectionsChange={setQuickSections}
            sections={quickSections}
            subject={quickTopics.subject}
            chapterSelections={quickTopics.chapterSelections}
          />
        </WorksheetWizardShell>
      ) : null}

      {view === 'custom-browse' ? (
        <CustomSelectFlow
          classId={classId}
          classLevel={String(defaultClassLevel)}
          onBack={() => setView('launchpad')}
          onCreated={async (worksheet) => {
            setQuickDetailWorksheet(worksheet);
            setView('quick-detail');
            setMessage('Worksheet created from your selected questions.');
            await invalidateWorksheets();
          }}
          subject={lockedKbSubject}
        />
      ) : null}

      {view === 'quick-detail' && quickDetailWorksheet ? (
        <WorksheetDetailView
          classId={classId}
          onBack={() => setView('launchpad')}
          onPublished={() => {
            void invalidateWorksheets();
          }}
          onSaved={(worksheet) => {
            setQuickDetailWorksheet(worksheet);
            void invalidateWorksheets();
          }}
          worksheet={quickDetailWorksheet}
        />
      ) : null}
    </div>
  );
}

function GeneratedPaperView({
  addQuestion,
  addedQuestionIds,
  assessment,
  focus,
  onBack,
  onEditQuestion,
  onOpenCustomPaper,
  onSaveDraft,
  questionEditPending,
  saveDraftPending,
}: {
  addQuestion: ReturnType<typeof useMutation<any, any, MathHelperAssessmentQuestion>>;
  addedQuestionIds: Set<string>;
  assessment: MathHelperAssessmentResponse;
  focus: string[];
  onBack: () => void;
  onEditQuestion: (question: MathHelperAssessmentQuestion, instruction: string) => Promise<MathHelperAssessmentQuestion>;
  onOpenCustomPaper: () => void;
  onSaveDraft: () => void;
  questionEditPending: boolean;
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
        onEditQuestion={onEditQuestion}
        questionEditPending={questionEditPending}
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
  onEditQuestion,
  questionEditPending,
  renderAction,
  title,
}: {
  badge: string;
  description: string;
  questions: Array<{ id: string; question: MathHelperAssessmentQuestion; sourceAssessment?: string | null }>;
  onEditQuestion?: (question: MathHelperAssessmentQuestion, instruction: string) => Promise<MathHelperAssessmentQuestion>;
  questionEditPending?: boolean;
  renderAction?: (question: MathHelperAssessmentQuestion) => ReactNode;
  title: string;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editInstruction, setEditInstruction] = useState('');
  const [submittingEditId, setSubmittingEditId] = useState<string | null>(null);

  const submitEdit = async (itemId: string, question: MathHelperAssessmentQuestion) => {
    const instruction = editInstruction.trim();
    if (!instruction || !onEditQuestion) return;
    setSubmittingEditId(itemId);
    try {
      await onEditQuestion(question, instruction);
      setEditingId(null);
      setEditInstruction('');
    } finally {
      setSubmittingEditId(null);
    }
  };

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
            const isUpdatingThisQuestion = submittingEditId === item.id || (questionEditPending && editingId === item.id);
            const isAnyQuestionUpdating = Boolean(submittingEditId) || Boolean(questionEditPending);
            return (
              <Card className="stitch-generated-question" key={item.id || `${question.body}-${index}`}>
                <CardContent className="stitch-generated-question__content">
                  <div className="stitch-generated-question__meta">
                    <Badge variant="accent">{`Q${index + 1}`}</Badge>
                    <Badge variant="outline">{formatQuestionType(question.questionType)}</Badge>
                    <Badge variant="outline">{formatDifficulty(question)}</Badge>
                    {item.sourceAssessment ? <Badge variant="secondary">{item.sourceAssessment}</Badge> : null}
                    <span>{`~${Math.max(1, Math.ceil((question.estimatedTimeSec ?? 120) / 60))} min`}</span>
                    {onEditQuestion ? (
                      <Button
                        disabled={isAnyQuestionUpdating}
                        onClick={() => {
                          setEditingId(item.id);
                          setEditInstruction('');
                        }}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        <Pencil size={14} />
                        Edit
                      </Button>
                    ) : null}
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

                  {editingId === item.id ? (
                    <div className="teacher-form">
                      <textarea
                        onChange={(event) => setEditInstruction(event.target.value)}
                        placeholder="Tell AI what to change in this question"
                        value={editInstruction}
                      />
                      <div className="teacher-inline-actions">
                        <Button disabled={isUpdatingThisQuestion || !editInstruction.trim()} onClick={() => void submitEdit(item.id, question)} size="sm" type="button">
                          {isUpdatingThisQuestion ? 'Updating...' : 'Update this question'}
                        </Button>
                        <Button
                          disabled={isUpdatingThisQuestion}
                          onClick={() => {
                            setEditingId(null);
                            setEditInstruction('');
                          }}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          Cancel
                        </Button>
                      </div>
                      {isUpdatingThisQuestion ? <div className="teacher-muted">AI is updating this question. Edit actions are disabled until it finishes.</div> : null}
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
