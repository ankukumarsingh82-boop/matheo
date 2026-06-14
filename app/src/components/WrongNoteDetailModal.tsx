import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Lightbulb, Sparkles } from 'lucide-react';
import { fetchProblemHint, fetchProblemSolution, fetchWrongNote } from '../lib/queries';
import { useT } from '../lib/i18n';
import { updateWrongNoteStatus } from '../lib/mutations';
import MathText from './MathText';
import Modal from './Modal';
import { toast } from './Toast';

type Props = {
  noteId: string | null;
  onClose: () => void;
};

export default function WrongNoteDetailModal({ noteId, onClose }: Props) {
  const qc = useQueryClient();
  const { t } = useT();
  const open = !!noteId;

  const detail = useQuery({
    queryKey: ['wn-detail', noteId],
    queryFn: () => fetchWrongNote(noteId!),
    enabled: open,
  });

  const isManualNote = detail.data?.noteMode === 'manual';

  const hint = useQuery({
    queryKey: ['hint', detail.data?.problemId],
    queryFn: () => fetchProblemHint(detail.data!.problemId),
    enabled: !!detail.data?.problemId && !isManualNote,
  });

  const solution = useQuery({
    queryKey: ['problem-solution', detail.data?.problemId],
    queryFn: () => fetchProblemSolution(detail.data!.problemId),
    enabled: !!detail.data?.problemId && !isManualNote,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['wn-list'] });
    qc.invalidateQueries({ queryKey: ['wn-stats'] });
    qc.invalidateQueries({ queryKey: ['wn-recent'] });
    qc.invalidateQueries({ queryKey: ['wn-due'] });
    qc.invalidateQueries({ queryKey: ['wn-detail', noteId] });
  };

  const masterMut = useMutation({
    mutationFn: (id: string) => updateWrongNoteStatus(id, 'MASTERED'),
    onSuccess: () => {
      toast(t('toast.master.permanent'), 'success');
      invalidate();
    },
    onError: () => toast(t('toast.master.failed'), 'error'),
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      subtitle={t('wn.detail.label')}
      title={detail.data?.problem ?? t('wn.detail.fallbackTitle')}
      width={720}
    >
      {detail.isLoading ? <div style={{ color: '#5C6B85', fontSize: 13 }}>{t('common.loading')}</div> : null}
      {detail.data ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ color: '#5C6B85', display: 'flex', flexWrap: 'wrap', fontSize: 12, gap: 8 }}>
            <span
              style={{
                backgroundColor: '#C25E2E15',
                borderRadius: 2,
                color: '#C25E2E',
                fontWeight: 600,
                padding: '3px 10px',
              }}
            >
              {detail.data.errorType}
            </span>
            <span>{detail.data.unit} · {detail.data.subUnit}</span>
            <span style={{ marginLeft: 'auto' }}>{detail.data.date}</span>
          </div>

          {detail.data.problemBody ? (
            <SectionLabel label={t('wn.detail.problemBody')}>
              <div
                className="serif"
                style={{
                  backgroundColor: '#F8F4E9',
                  border: '1px solid #14285018',
                  borderRadius: 4,
                  color: '#142850',
                  fontSize: 15,
                  lineHeight: 1.7,
                  padding: 16,
                  whiteSpace: 'pre-wrap',
                }}
              >
                <MathText text={detail.data.problemBody} />
              </div>
            </SectionLabel>
          ) : null}

          {detail.data.problemImageUrl ? (
            <SectionLabel label="Attached image">
              <img
                src={detail.data.problemImageUrl}
                alt="Self-added question"
                style={{
                  backgroundColor: '#F8F4E9',
                  border: '1px solid #14285018',
                  borderRadius: 4,
                  maxWidth: '100%',
                }}
              />
            </SectionLabel>
          ) : null}

          {!isManualNote && detail.data.markingAnalysis ? <MarkingAnalysisPanel marking={detail.data.markingAnalysis} /> : null}

          {!isManualNote && solution.data && solution.data.steps.length > 0 ? (
            <SectionLabel label={t('wn.detail.solution')}>
              <ol style={{ display: 'flex', flexDirection: 'column', gap: 8, listStyle: 'none', margin: 0, padding: 0 }}>
                {solution.data.steps.map((step) => {
                  const stepLabel = step.stepType === 'CONCEPT'
                    ? t('study.step.concept')
                    : step.stepType === 'PROCESS'
                      ? t('study.step.process')
                      : t('study.step.answer');

                  return (
                    <li
                      key={step.stepIndex}
                      style={{
                        backgroundColor: '#F8F4E9',
                        border: '1px solid #14285018',
                        borderRadius: 4,
                        padding: '12px 14px',
                      }}
                    >
                      <div style={{ alignItems: 'center', display: 'flex', gap: 8, marginBottom: 6 }}>
                        <span
                          style={{
                            backgroundColor: '#142850',
                            borderRadius: 2,
                            color: '#EFEBDF',
                            fontSize: 10,
                            fontWeight: 700,
                            letterSpacing: '0.05em',
                            padding: '2px 8px',
                          }}
                        >
                          {step.stepIndex}/{solution.data.steps.length} · {stepLabel}
                        </span>
                      </div>
                      <div style={{ color: '#142850', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                        <MathText text={step.prompt} />
                      </div>
                      {step.correctChoice ? (
                        <div
                          style={{
                            alignItems: 'center',
                            backgroundColor: '#5A8A4515',
                            border: '1px solid #5A8A4540',
                            borderRadius: 4,
                            color: '#142850',
                            display: 'inline-flex',
                            fontFamily: 'Source Serif 4, Georgia, serif',
                            fontSize: 13,
                            gap: 8,
                            padding: '6px 10px',
                          }}
                        >
                          <CheckCircle2 size={12} color="#5A8A45" />
                          <span>
                            <MathText text={step.correctChoice.text} />
                          </span>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </SectionLabel>
          ) : null}

          {detail.data.problemAnswer ? (
            <div
              style={{
                alignItems: 'center',
                backgroundColor: '#5A8A4515',
                border: '1px solid #5A8A4540',
                borderLeft: '3px solid #5A8A45',
                borderRadius: '0 4px 4px 0',
                display: 'flex',
                gap: 10,
                padding: '14px 16px',
              }}
            >
              <CheckCircle2 size={16} color="#5A8A45" />
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span
                  style={{
                    color: '#5A8A45',
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: '0.18em',
                    textTransform: 'uppercase',
                  }}
                >
                  {t('wn.detail.answer')}
                </span>
                <span style={{ color: '#142850', fontFamily: 'Source Serif 4, Georgia, serif', fontSize: 15, fontWeight: 600 }}>
                  <MathText text={detail.data.problemAnswer} />
                </span>
              </div>
            </div>
          ) : null}

          {detail.data.problemConcept ? (
            <div>
              <div
                style={{
                  alignItems: 'center',
                  color: '#C25E2E',
                  display: 'flex',
                  fontSize: 11,
                  fontWeight: 600,
                  gap: 6,
                  letterSpacing: '0.15em',
                  marginBottom: 8,
                  textTransform: 'uppercase',
                }}
              >
                <Lightbulb size={13} /> {t('wn.detail.concept')}
              </div>
              <div
                style={{
                  backgroundColor: '#F8F4E9',
                  border: '1px solid #14285020',
                  borderLeft: '3px solid #C25E2E',
                  borderRadius: '0 4px 4px 0',
                  color: '#142850',
                  fontSize: 13,
                  lineHeight: 1.7,
                  padding: 14,
                  whiteSpace: 'pre-wrap',
                }}
              >
                <div>
                  <MathText text={detail.data.problemConcept} />
                </div>
                {detail.data.problemFormula ? (
                  <div
                    style={{
                      backgroundColor: '#EFEBDF',
                      border: '1px solid #14285020',
                      borderRadius: 4,
                      marginTop: 10,
                      padding: '10px 12px',
                    }}
                  >
                    <div
                      style={{
                        color: '#1FB8C4',
                        fontSize: 10,
                        fontWeight: 700,
                        letterSpacing: '0.18em',
                        marginBottom: 4,
                        textTransform: 'uppercase',
                      }}
                    >
                      {t('wn.detail.formula')}
                    </div>
                    <div style={{ color: '#142850', fontFamily: 'Source Serif 4, Georgia, serif', fontSize: 13 }}>
                      <MathText text={detail.data.problemFormula} />
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {detail.data.insight.trim() ? (
            <div style={{ backgroundColor: '#14285008', borderLeft: '2px solid #C25E2E', borderRadius: '0 4px 4px 0', padding: 16 }}>
              <div style={{ alignItems: 'flex-start', display: 'flex', gap: 8 }}>
                <Sparkles size={14} color="#C25E2E" style={{ flexShrink: 0, marginTop: 3 }} />
                <div style={{ fontSize: 13, lineHeight: 1.65 }}>
                  <MathText text={detail.data.insight} />
                </div>
              </div>
            </div>
          ) : null}

          {!isManualNote && hint.data?.hint ? (
            <SectionLabel label={t('wn.detail.hint')}>
              <div
                style={{
                  backgroundColor: '#F8F4E9',
                  border: '1px solid #14285018',
                  borderRadius: 4,
                  fontSize: 13,
                  lineHeight: 1.65,
                  padding: 12,
                }}
              >
                <MathText text={hint.data.hint} />
              </div>
            </SectionLabel>
          ) : null}

          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', paddingTop: 8 }}>
            {detail.data.status !== 'mastered' ? (
              <button
                disabled={masterMut.isPending}
                onClick={() => masterMut.mutate(detail.data.id)}
                style={{
                  alignItems: 'center',
                  backgroundColor: 'transparent',
                  border: '1px solid #14285030',
                  borderRadius: 4,
                  color: '#5C6B85',
                  cursor: 'pointer',
                  display: 'flex',
                  fontFamily: 'inherit',
                  fontSize: 12,
                  gap: 6,
                  padding: '8px 14px',
                }}
              >
                <CheckCircle2 size={12} /> {masterMut.isPending ? t('common.loading') : 'Mark done'}
              </button>
            ) : (
              <span style={{ alignItems: 'center', color: '#5A8A45', display: 'flex', fontSize: 12, gap: 6 }}>
                <CheckCircle2 size={14} /> Done
              </span>
            )}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

function SectionLabel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div style={{ color: '#8B95AB', fontSize: 11, letterSpacing: '0.15em', marginBottom: 8, textTransform: 'uppercase' }}>
        {label}
      </div>
      {children}
    </div>
  );
}

function MarkingAnalysisPanel({ marking }: { marking: NonNullable<import('../lib/queries').WrongNoteCard['markingAnalysis']> }) {
  const missing = marking.missingSteps ?? [];
  const satisfied = marking.satisfiedSteps ?? [];
  const hasStepResults = (marking.stepResults?.length ?? 0) > 0;
  const allPresent = marking.isComplete === true || (
    hasStepResults &&
    missing.length === 0 &&
    marking.hasConceptualError !== true &&
    marking.finalAnswerCorrect !== false &&
    typeof marking.totalMarks === 'number' &&
    marking.awardedMarks === marking.totalMarks
  );

  return (
    <div>
      <div style={{ color: '#C25E2E', fontSize: 11, fontWeight: 600, letterSpacing: '0.15em', marginBottom: 8, textTransform: 'uppercase' }}>
        Descriptive answer check
      </div>
      <div
        style={{
          backgroundColor: allPresent ? '#E8F5E9' : '#FFF8E1',
          border: '1px solid #EAD8A4',
          borderRadius: 4,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: 14,
        }}
      >
        <div style={{ color: '#142850', fontSize: 13, lineHeight: 1.65 }}>
          <strong>{marking.awardedMarks ?? 0}/{marking.totalMarks ?? 0} marks</strong>{' '}
          {allPresent ? 'All required steps are present for full descriptive-answer marks.' : marking.overallFeedback}
        </div>
        {missing.length > 0 ? <MarkingList title="Steps to add" items={missing} tone="warn" /> : null}
        {!allPresent && satisfied.length > 0 ? <MarkingList title="Steps present" items={satisfied} /> : null}
        {marking.improvementFocus ? (
          <div style={{ color: '#9A6A00', fontSize: 12.5 }}>
            <MathText text={marking.improvementFocus} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function MarkingList({ title, items, tone }: { title: string; items: string[]; tone?: 'warn' }) {
  return (
    <div>
      <div
        style={{
          color: tone === 'warn' ? '#C25E2E' : '#5A8A45',
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.14em',
          marginBottom: 5,
          textTransform: 'uppercase',
        }}
      >
        {title}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        {items.map((item, index) => (
          <div key={index} style={{ color: '#142850', fontSize: 12.5, lineHeight: 1.55 }}>
            <MathText text={item} />
          </div>
        ))}
      </div>
    </div>
  );
}
