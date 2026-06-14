import { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, FilePenLine, FileText, Image as ImageIcon, Upload } from 'lucide-react';
import Modal from './Modal';
import { toast } from './Toast';
import { AiStageNotice } from './AiStageNotice';
import { get } from '../lib/api';
import type { Problem } from '../lib/queries';
import { createManualWrongNote, createWrongNoteStream, uploadWrongNotePhotoStream, uploadWrongNotePdfStream, type WrongNoteUploadResponse } from '../lib/mutations';
import { useT } from '../lib/i18n';
import MathText from './MathText';

type Mode = 'manual' | 'text' | 'photo' | 'pdf';
type Props = {
  open: boolean;
  initialMode?: Mode;
  onClose: () => void;
};

const MAX_UPLOAD_FILES = 10;

const wrongNoteTextStages = [
  'Backend: loading the selected problem',
  'LangGraph: classifying class, chapter, topic, and concepts',
  'LangGraph: retrieving curriculum and marking scheme context',
  'LangGraph: solving and verifying the expected answer',
  'LangGraph: checking descriptive-answer marks',
  'Backend: saving wrong-note insight when an issue is found',
];

const wrongNoteManualStages = [
  'Backend: reading the self-added question details',
  'AI classifier: identifying NCERT chapter and topic only',
  'Backend: creating the wrong-note record',
];

const wrongNoteUploadStages = [
  'OCR workflow: reading uploaded image/PDF content',
  'OCR workflow: separating question, student work, and final answer',
  'LangGraph: classifying class, chapter, topic, and concepts',
  'LangGraph: retrieving curriculum and marking scheme context',
  'LangGraph: solving and verifying the expected answer',
  'LangGraph: checking missing descriptive-answer steps',
  'Backend: saving wrong-note feedback when an issue is found',
];

export default function RegisterWrongNoteModal({ open, initialMode = 'text', onClose }: Props) {
  const { t } = useT();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [problemId, setProblemId] = useState('');
  const [insight, setInsight] = useState('');
  const [studentAnswer, setStudentAnswer] = useState('');
  const [manualQuestion, setManualQuestion] = useState('');
  const [manualAnswer, setManualAnswer] = useState('');
  const [manualImage, setManualImage] = useState<File | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [analysisResult, setAnalysisResult] = useState<WrongNoteUploadResponse | null>(null);
  const [aiStage, setAiStage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();

  // 모달이 새로 열릴 때마다 호출자가 지정한 initialMode 로 탭을 동기화 (이전 호출 잔여 상태 방지)
  useEffect(() => {
    if (open) setMode(initialMode);
  }, [open, initialMode]);

  const ERROR_TYPES = [
    { key: 'CONCEPT_MISUNDERSTANDING', label: t('wn.regModal.errorType.concept') },
    { key: 'CALCULATION_MISTAKE',      label: t('wn.regModal.errorType.calc') },
    { key: 'TIME_SHORTAGE',            label: t('wn.regModal.errorType.time') },
    { key: 'OTHER',                    label: t('wn.regModal.errorType.other') },
  ];
  const [errorType, setErrorType] = useState(ERROR_TYPES[0].key);

  const problemsQ = useQuery({
    queryKey: ['problems-pick'],
    queryFn: () => get<Problem[]>('/problems'),
    enabled: open && mode === 'text',
  });

  const reset = () => { setProblemId(''); setErrorType(ERROR_TYPES[0].key); setInsight(''); setStudentAnswer(''); setManualQuestion(''); setManualAnswer(''); setManualImage(null); setFiles([]); setAnalysisResult(null); setAiStage(null); };
  const close = () => { reset(); onClose(); };

  const selectMode = (nextMode: Mode) => {
    if (nextMode !== mode) {
      setFiles([]);
      setAnalysisResult(null);
      setAiStage(null);
    }
    setMode(nextMode);
  };

  const addFiles = (selected: File[]) => {
    if (!selected.length) return;
    const accepted = selected.filter((file) => isAcceptedUpload(mode, file));
    if (!accepted.length) return;
    setAnalysisResult(null);
    setAiStage(null);
    setFiles((current) => {
      const seen = new Set(current.map(fileKey));
      const next = [...current];
      for (const file of accepted) {
        const key = fileKey(file);
        if (!seen.has(key) && next.length < MAX_UPLOAD_FILES) {
          seen.add(key);
          next.push(file);
        }
      }
      return next;
    });
  };

  const clearFiles = () => {
    setAnalysisResult(null);
    setAiStage(null);
    setFiles([]);
  };

  const removeFile = (index: number) => {
    setAnalysisResult(null);
    setAiStage(null);
    setFiles((current) => current.filter((_, i) => i !== index));
  };

  const createMut = useMutation({
    mutationFn: () => createWrongNoteStream({
      problemId,
      errorType,
      insight: insight.trim() || undefined,
      studentAnswer: studentAnswer.trim() || undefined,
    }, setAiStage),
    onSuccess: (r) => {
      if (r.savedWrongNote === false) {
        setAiStage(null);
        toast(r.message ?? 'The answer was not marked wrong, so no wrong note was saved.', 'info');
        return;
      }
      toast(r.message ?? t('toast.wn.added'), 'success');
      qc.invalidateQueries({ queryKey: ['wn-list'] });
      qc.invalidateQueries({ queryKey: ['wn-stats'] });
      qc.invalidateQueries({ queryKey: ['wn-recent'] });
      setAiStage(null);
      close();
    },
    onError: (e: any) => { setAiStage(null); toast(e?.response?.data?.error?.message ?? e?.message ?? t('toast.wn.addFailed'), 'error'); },
  });

  const manualMut = useMutation({
    mutationFn: () => {
      setAiStage('AI classifier: identifying NCERT chapter and topic only');
      return createManualWrongNote({
        question: manualQuestion,
        answer: manualAnswer,
        studentAnswer,
        insight,
        errorType,
        image: manualImage,
      });
    },
    onSuccess: (r) => {
      toast(r.message ?? t('toast.wn.added'), 'success');
      qc.invalidateQueries({ queryKey: ['wn-list'] });
      qc.invalidateQueries({ queryKey: ['wn-stats'] });
      qc.invalidateQueries({ queryKey: ['wn-recent'] });
      setAiStage(null);
      close();
    },
    onError: (e: any) => { setAiStage(null); toast(e?.response?.data?.error?.message ?? t('toast.wn.addFailed'), 'error'); },
  });

  const photoMut = useMutation({
    mutationFn: (selected: File[]) => uploadWrongNotePhotoStream(selected, setAiStage),
    onSuccess: (r) => {
      toast(r.message ?? t('toast.wn.uploadDone'), r.ok ? 'success' : 'info');
      setAnalysisResult(r);
      qc.invalidateQueries({ queryKey: ['wn-list'] });
      qc.invalidateQueries({ queryKey: ['wn-stats'] });
      qc.invalidateQueries({ queryKey: ['wn-recent'] });
      setAiStage(null);
    },
    onError: () => { setAiStage(null); toast(t('toast.wn.uploadFailed'), 'error'); },
  });

  const pdfMut = useMutation({
    mutationFn: (selected: File[]) => uploadWrongNotePdfStream(selected, setAiStage),
    onSuccess: (r) => {
      toast(r.message ?? t('toast.wn.pdfDone'), r.ok ? 'success' : 'info');
      setAnalysisResult(r);
      qc.invalidateQueries({ queryKey: ['wn-list'] });
      qc.invalidateQueries({ queryKey: ['wn-stats'] });
      qc.invalidateQueries({ queryKey: ['wn-recent'] });
      setAiStage(null);
    },
    onError: () => { setAiStage(null); toast(t('toast.wn.pdfFailed'), 'error'); },
  });

  const MODES: Array<{ key: Mode; label: string; sub: string; Icon: any; color: string }> = [
    { key: 'manual', label: 'Question review', sub: 'AI classifies unit only', Icon: FilePenLine, color: '#5A8A45' },
    { key: 'photo', label: t('wn.register.photo'), sub: t('wn.register.photoSub'), Icon: Camera, color: '#C25E2E' },
    { key: 'text',  label: t('wn.register.text'),  sub: t('wn.register.textSub'),  Icon: FileText, color: '#C7791F' },
    { key: 'pdf',   label: t('wn.register.pdf'),   sub: t('wn.register.pdfSub'),   Icon: ImageIcon, color: '#5A8A45' },
  ];
  const uploadPending = photoMut.isPending || pdfMut.isPending;

  return (
    <Modal open={open} onClose={close} subtitle={t('wn.regModal.label')} title={t('wn.regModal.title')} width={620}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8, marginBottom: 24 }}>
        {MODES.map((opt) => {
          const I = opt.Icon;
          const active = mode === opt.key;
          return (
            <button key={opt.key} onClick={() => selectMode(opt.key)} style={{
              padding: 14, backgroundColor: active ? '#142850' : '#EFEBDF',
              color: active ? '#EFEBDF' : '#142850',
              border: '1px solid ' + (active ? '#142850' : '#14285030'),
              borderRadius: 4, cursor: 'pointer', fontFamily: 'inherit',
              display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8, textAlign: 'left',
            }}>
              <I size={18} color={active ? '#D9A055' : opt.color} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{opt.label}</div>
                <div style={{ fontSize: 11, color: active ? '#AAB4C5' : '#5C6B85', marginTop: 2 }}>{opt.sub}</div>
              </div>
            </button>
          );
        })}
      </div>

      {mode === 'manual' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Field label="Question">
            <textarea
              value={manualQuestion}
              onChange={(e) => setManualQuestion(e.target.value)}
              rows={4}
              placeholder="Type or paste the question. You can also attach a photo below."
              style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }}
            />
          </Field>
          <Field label="Question photo (optional)">
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setManualImage(e.target.files?.[0] ?? null)}
              style={inputStyle}
            />
            {manualImage && <span style={{ fontSize: 11, color: '#5C6B85' }}>{manualImage.name}</span>}
          </Field>
          <Field label="Correct answer (optional)">
            <input value={manualAnswer} onChange={(e) => setManualAnswer(e.target.value)} placeholder="e.g. x = 4" style={inputStyle} />
          </Field>
          <Field label="Your wrong answer (optional)">
            <input value={studentAnswer} onChange={(e) => setStudentAnswer(e.target.value)} placeholder="e.g. x = -4" style={inputStyle} />
          </Field>
          <Field label={t('wn.regModal.field.errorType')}>
            <select value={errorType} onChange={(e) => setErrorType(e.target.value)} style={inputStyle}>
              {ERROR_TYPES.map((et) => <option key={et.key} value={et.key}>{et.label}</option>)}
            </select>
          </Field>
          <Field label={t('wn.regModal.field.note')}>
            <textarea value={insight} onChange={(e) => setInsight(e.target.value)} rows={3} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} />
          </Field>
          <div style={{ fontSize: 11, color: '#8B95AB', lineHeight: 1.6 }}>
            AI may classify the unit/chapter only. It will not solve, mark, or judge your descriptive answer.
          </div>
          <AiStageNotice active={manualMut.isPending} stage={aiStage} stages={wrongNoteManualStages} compact style={aiStageStyle} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button onClick={close} style={btnGhost}>{t('common.cancel')}</button>
            <button
              disabled={(!manualQuestion.trim() && !manualImage) || manualMut.isPending}
              onClick={() => manualMut.mutate()}
              style={btnPrimary}
            >
              {manualMut.isPending ? t('wn.regModal.submit.busy') : t('wn.regModal.submit.label')}
            </button>
          </div>
        </div>
      )}

      {mode === 'text' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Field label={t('wn.regModal.field.problem')}>
            <select
              value={problemId}
              onChange={(e) => setProblemId(e.target.value)}
              style={inputStyle}
            >
              <option value="">{t('wn.regModal.field.problem.placeholder')}</option>
              {(problemsQ.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.source} ({p.difficulty})</option>
              ))}
            </select>
          </Field>
          <Field label={t('wn.regModal.field.errorType')}>
            <select value={errorType} onChange={(e) => setErrorType(e.target.value)} style={inputStyle}>
              {ERROR_TYPES.map((et) => <option key={et.key} value={et.key}>{et.label}</option>)}
            </select>
          </Field>
          <Field label="Your answer">
            <input
              value={studentAnswer}
              onChange={(e) => setStudentAnswer(e.target.value)}
              placeholder="e.g. x = 4"
              style={inputStyle}
            />
          </Field>
          <Field label={t('wn.regModal.field.note')}>
            <textarea
              value={insight}
              onChange={(e) => setInsight(e.target.value)}
              rows={4}
              style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }}
            />
          </Field>
          <AiStageNotice active={createMut.isPending} stage={aiStage} stages={wrongNoteTextStages} compact style={aiStageStyle} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button onClick={close} style={btnGhost}>{t('common.cancel')}</button>
            <button
              disabled={!problemId || createMut.isPending}
              onClick={() => createMut.mutate()}
              style={btnPrimary}
            >
              {createMut.isPending ? t('wn.regModal.submit.busy') : t('wn.regModal.submit.label')}
            </button>
          </div>
        </div>
      )}

      {(mode === 'photo' || mode === 'pdf') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              addFiles(Array.from(e.dataTransfer.files ?? []));
            }}
            style={{
              border: '1px dashed #14285030', borderRadius: 4, padding: 24,
              backgroundColor: '#EFEBDF', textAlign: 'center',
            }}
          >
            <Upload size={20} color="#5C6B85" />
            <div style={{ fontSize: 13, color: '#5C6B85', margin: '10px 0 14px' }}>
              {mode === 'photo' ? t('wn.regModal.upload.imgHint') : t('wn.regModal.upload.pdfHint')}
            </div>
            <div style={{ fontSize: 11, color: '#8B95AB', lineHeight: 1.5, margin: '-6px 0 12px' }}>
              {t('wn.regModal.upload.multiHint')}
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={mode === 'photo' ? 'image/*' : 'application/pdf'}
              onChange={(e) => {
                addFiles(Array.from(e.target.files ?? []));
                e.currentTarget.value = '';
              }}
              style={{ display: 'none' }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{ ...btnPrimary, padding: '9px 14px', backgroundColor: '#C25E2E' }}
            >
              {files.length > 0 ? t('wn.regModal.upload.addMore') : t('wn.regModal.upload.addFiles')}
            </button>
            {files.length > 0 && (
              <div style={{ marginTop: 16, padding: 12, borderRadius: 6, background: '#F8F4E9', border: '1px solid #14285020', display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ fontSize: 10.5, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#142850', fontWeight: 700 }}>
                    {t('wn.regModal.upload.queued', { n: files.length, max: MAX_UPLOAD_FILES })}
                  </div>
                  <button type="button" onClick={clearFiles} style={{ border: 'none', background: 'transparent', color: '#C25E2E', cursor: 'pointer', fontSize: 11 }}>
                    {t('wn.regModal.upload.clear')}
                  </button>
                </div>
                {files.map((file, index) => (
                  <div key={fileKey(file)} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', padding: '8px 9px', background: '#EFEBDF', border: '1px solid #14285018', borderRadius: 4 }}>
                    <span style={{ minWidth: 0, fontSize: 11, color: '#142850', fontFamily: 'Source Serif 4, Georgia, serif', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {index + 1}. {file.name} · {(file.size / 1024).toFixed(1)}KB
                    </span>
                    <button type="button" onClick={() => removeFile(index)} style={{ border: 'none', background: 'transparent', color: '#C25E2E', cursor: 'pointer', fontSize: 11 }}>
                      {t('wn.regModal.upload.remove')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div style={{ fontSize: 11, color: '#8B95AB', lineHeight: 1.6 }}>
            {t('wn.regModal.upload.aiNote')}
          </div>
          <AiStageNotice active={uploadPending} stage={aiStage} stages={wrongNoteUploadStages} compact style={aiStageStyle} />
          {analysisResult?.result && <WrongNoteMarkingResult data={analysisResult} />}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button onClick={close} style={btnGhost}>{t('common.cancel')}</button>
            <button
              disabled={files.length === 0 || (mode === 'photo' ? photoMut.isPending : pdfMut.isPending)}
              onClick={() => files.length > 0 && (mode === 'photo' ? photoMut.mutate(files) : pdfMut.mutate(files))}
              style={btnPrimary}
            >
              {(mode === 'photo' ? photoMut.isPending : pdfMut.isPending) ? t('wn.regModal.upload.busy') : `${t('wn.regModal.upload.submit')} (${files.length})`}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function fileKey(file: File) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function isAcceptedUpload(mode: Mode, file: File) {
  const name = file.name.toLowerCase();
  if (mode === 'pdf') return file.type === 'application/pdf' || name.endsWith('.pdf');
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(name);
}

function WrongNoteMarkingResult({ data }: { data: WrongNoteUploadResponse }) {
  const result = data.result;
  if (!result) return null;
  const marking = result.stepwiseMarking;
  const missing = marking?.missingSteps ?? [];
  const satisfied = marking?.satisfiedSteps ?? [];
  const hasStepResults = (marking?.stepResults?.length ?? 0) > 0;
  const allPresent = !!marking && (marking.isComplete === true || (
    hasStepResults
    && missing.length === 0
    && marking.hasConceptualError !== true
    && marking.finalAnswerCorrect !== false
    && typeof marking.totalMarks === 'number'
    && marking.awardedMarks === marking.totalMarks
  ));
  const hasStudentWork = data.extracted?.hasStudentWork === true;

  return (
    <div style={{ border: '1px solid #14285020', borderRadius: 6, background: '#F8F4E9', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontSize: 11, letterSpacing: '0.15em', textTransform: 'uppercase', color: '#8B95AB' }}>
        Step check result
      </div>
      {data.message && (
        <div style={{ fontSize: 13, color: allPresent ? '#2E7D32' : '#9A6A00', lineHeight: 1.6 }}>
          {data.message}
        </div>
      )}
      {marking && (
        <div style={{ fontSize: 13, color: '#142850', lineHeight: 1.6 }}>
          <strong>{marking.awardedMarks ?? 0}/{marking.totalMarks ?? 0} marks</strong>{' '}
          <MathText mode="llm-math" text={allPresent ? 'All required steps are present.' : (marking.overallFeedback ?? '')} />
        </div>
      )}
      {missing.length > 0 && (
        <StepFeedbackList title="Steps to add" items={missing} tone="warn" />
      )}
      {!allPresent && satisfied.length > 0 && (
        <StepFeedbackList title="Steps present" items={satisfied} />
      )}
      {!hasStudentWork && result.steps?.length > 0 && (
        <StepFeedbackList title="Reference solution" items={result.steps} />
      )}
    </div>
  );
}

function StepFeedbackList({ title, items, tone }: { title: string; items: string[]; tone?: 'warn' }) {
  return (
    <div>
      <div style={{ fontSize: 10.5, letterSpacing: '0.14em', textTransform: 'uppercase', color: tone === 'warn' ? '#C25E2E' : '#5A8A45', marginBottom: 6, fontWeight: 700 }}>
        {title}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {items.map((item, index) => (
          <div key={index} style={{ padding: '8px 10px', borderRadius: 4, background: tone === 'warn' ? '#FFF8E1' : '#FFFFFF80', border: '1px solid #14285014', fontSize: 12.5, lineHeight: 1.55 }}>
            <MathText mode="llm-math" text={item} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 11, color: '#8B95AB', letterSpacing: '0.1em', textTransform: 'uppercase' }}>{label}</span>
      {children}
    </label>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '10px 12px', fontSize: 13, border: '1px solid #14285030',
  borderRadius: 4, backgroundColor: '#EFEBDF', outline: 'none', fontFamily: 'inherit',
};
const btnPrimary: React.CSSProperties = {
  padding: '10px 18px', backgroundColor: '#142850', color: '#EFEBDF',
  border: 'none', borderRadius: 4, fontSize: 13, fontWeight: 600,
  cursor: 'pointer', fontFamily: 'inherit',
};
const btnGhost: React.CSSProperties = {
  padding: '10px 18px', backgroundColor: 'transparent', color: '#142850',
  border: '1px solid #14285030', borderRadius: 4, fontSize: 13,
  cursor: 'pointer', fontFamily: 'inherit',
};
const aiStageStyle: React.CSSProperties = {
  marginTop: 2,
};
