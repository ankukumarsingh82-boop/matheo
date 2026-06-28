import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronDown, Clock3, Trash2 } from 'lucide-react';
import MathText from '../MathText';
import { toast } from '../Toast';
import {
  fetchOfflineMathHelperRequests,
  markOfflineMathHelperRequestViewed,
  removeOfflineMathHelperRequest,
  type MathHelperOcrSolveItem,
  type MathHelperOcrSolveResponse,
  type MathHelperSolveResponse,
  type OfflineMathHelperRequest,
} from '../../lib/mathHelper';

const QUERY_KEY = ['math-helper-offline-requests'];

export function OfflineMathHelperPanel() {
  const [openId, setOpenId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const requests = useQuery({
    queryKey: QUERY_KEY,
    queryFn: fetchOfflineMathHelperRequests,
    refetchInterval: (query) => {
      const items = (query.state.data ?? []) as OfflineMathHelperRequest[];
      return items.some((item) => item.status === 'QUEUED' || item.status === 'PROCESSING') ? 4000 : false;
    },
  });

  const markViewed = useMutation({
    mutationFn: markOfflineMathHelperRequestViewed,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast('Offline answer marked as viewed.', 'success');
    },
  });

  const remove = useMutation({
    mutationFn: removeOfflineMathHelperRequest,
    onSuccess: (_, requestId) => {
      if (openId === requestId) setOpenId(null);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast('Offline request removed.', 'success');
    },
  });

  const items = requests.data ?? [];
  const readyCount = useMemo(() => items.filter((item) => item.status === 'READY' && !item.viewedAt).length, [items]);

  return (
    <section className="stitch-surface-card" style={{ display: 'grid', gap: 14, padding: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
        <div>
          <div className="stitch-card-title" style={{ marginBottom: 4 }}>
            <Clock3 size={18} />
            <h2>Offline mode</h2>
          </div>
          <div className="stitch-inline-note">
            {readyCount > 0
              ? `${readyCount} saved answer${readyCount > 1 ? 's are' : ' is'} ready to open.`
              : 'Queue a solve or corrector request, close the app, and open the result later.'}
          </div>
        </div>
      </div>

      {requests.isLoading ? <div className="stitch-inline-note">Loading offline requests...</div> : null}
      {requests.isError ? <div className="stitch-inline-error">Could not load offline requests.</div> : null}

      {!requests.isLoading && !items.length ? (
        <div className="stitch-inline-note">No offline requests yet.</div>
      ) : null}

      {items.length ? (
        <div style={{ display: 'grid', gap: 10 }}>
          {items.map((item) => {
            const expanded = item.id === openId;
            const busy = markViewed.isPending || remove.isPending;
            return (
              <article
                key={item.id}
                style={{ border: '1px solid rgba(26, 36, 54, 0.12)', borderRadius: 16, background: 'rgba(255,255,255,0.72)' }}
              >
                <button
                  type="button"
                  onClick={() => setOpenId(expanded ? null : item.id)}
                  style={{
                    width: '100%',
                    padding: 14,
                    border: 'none',
                    background: 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <div style={{ display: 'grid', gap: 5, minWidth: 0 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                      <StatusPill item={item} />
                      <span className="stitch-inline-note">{item.requestType === 'SOLVE' ? 'Solve' : 'Corrector'}</span>
                      {item.classLevel ? <span className="stitch-inline-note">{`Class ${item.classLevel}`}</span> : null}
                    </div>
                    <div style={{ color: 'var(--stitch-ink, #1a2436)', lineHeight: 1.45, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {summarizeRequest(item)}
                    </div>
                  </div>
                  <ChevronDown size={18} style={{ transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.15s ease' }} />
                </button>

                {expanded ? (
                  <div style={{ padding: '0 14px 14px', display: 'grid', gap: 12 }}>
                    <div className="stitch-inline-note">
                      {formatTime(item.createdAt)}
                      {item.completedAt ? ` · finished ${formatTime(item.completedAt)}` : ''}
                    </div>

                    {item.question ? (
                      <DetailBlock label="Question">
                        <MathText mode="llm-math" text={cleanMathText(item.question)} />
                      </DetailBlock>
                    ) : null}

                    {item.studentAnswer ? (
                      <DetailBlock label="Your answer">
                        <MathText mode="llm-math" text={cleanMathText(item.studentAnswer)} />
                      </DetailBlock>
                    ) : null}

                    {item.uploadNames.length ? (
                      <DetailBlock label="Uploads">
                        <div style={{ display: 'grid', gap: 4 }}>
                          {item.uploadNames.map((name) => <div key={name}>{name}</div>)}
                        </div>
                      </DetailBlock>
                    ) : null}

                    {item.status === 'FAILED' ? (
                      <div className="stitch-inline-error">{item.errorMessage ?? 'This offline request failed.'}</div>
                    ) : null}

                    {item.status === 'READY' && item.result ? <OfflineResult item={item} /> : null}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' }}>
                      {item.status === 'READY' && !item.viewedAt ? (
                        <button
                          type="button"
                          className="stitch-link-button"
                          disabled={busy}
                          onClick={() => markViewed.mutate(item.id)}
                        >
                          <CheckCircle2 size={16} />
                          Mark viewed
                        </button>
                      ) : null}
                      {item.viewedAt || item.status === 'FAILED' ? (
                        <button
                          type="button"
                          className="stitch-link-button stitch-link-button--muted"
                          disabled={busy}
                          onClick={() => remove.mutate(item.id)}
                        >
                          <Trash2 size={16} />
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

function OfflineResult({ item }: { item: OfflineMathHelperRequest }) {
  if (item.requestType === 'SOLVE') {
    return <SolveResult result={item.result as MathHelperSolveResponse} />;
  }

  return <OcrResult result={item.result as MathHelperOcrSolveResponse} />;
}

function SolveResult({ result }: { result: MathHelperSolveResponse }) {
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <DetailBlock label="Concept">
        {[result.detected.chapter, result.detected.topic].filter(Boolean).join(' · ') || '—'}
      </DetailBlock>
      <DetailBlock label="Verified answer">
        <MathText mode="llm-math" text={cleanMathText(result.answer)} />
      </DetailBlock>
      {result.stepwiseMarking ? (
        <DetailBlock label="Marks">
          {`${result.stepwiseMarking.awardedMarks ?? 0}/${result.stepwiseMarking.totalMarks ?? 0}`}
        </DetailBlock>
      ) : null}
      {result.steps?.length ? (
        <DetailBlock label="Steps">
          <div style={{ display: 'grid', gap: 8 }}>
            {result.steps.slice(0, 6).map((step, index) => (
              <div key={`${step}-${index}`} style={{ lineHeight: 1.55 }}>
                <MathText mode="llm-math" text={cleanMathText(step)} />
              </div>
            ))}
          </div>
        </DetailBlock>
      ) : null}
      {result.hints?.length ? (
        <DetailBlock label="Hints">
          <div style={{ display: 'grid', gap: 6 }}>
            {result.hints.slice(0, 4).map((hint, index) => (
              <div key={`${hint}-${index}`} style={{ lineHeight: 1.55 }}>
                <MathText mode="llm-math" text={cleanMathText(hint)} />
              </div>
            ))}
          </div>
        </DetailBlock>
      ) : null}
    </div>
  );
}

function OcrResult({ result }: { result: MathHelperOcrSolveResponse }) {
  const items = result.items?.length
    ? result.items
    : [{ index: 0, extracted: result.extracted, result: result.result, message: result.message } satisfies MathHelperOcrSolveItem];

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {items.map((item, index) => (
        <div key={`${item.index ?? index}-${item.extracted?.question ?? item.result.answer}`} style={{ borderTop: index === 0 ? 'none' : '1px solid rgba(26, 36, 54, 0.08)', paddingTop: index === 0 ? 0 : 12, display: 'grid', gap: 10 }}>
          {item.extracted?.question ? (
            <DetailBlock label={items.length > 1 ? `Problem ${index + 1}` : 'Problem'}>
              <MathText mode="llm-math" text={cleanMathText(item.extracted.question)} />
            </DetailBlock>
          ) : null}
          <SolveResult result={item.result} />
          {item.message ? <div className="stitch-inline-note">{item.message}</div> : null}
        </div>
      ))}
    </div>
  );
}

function StatusPill({ item }: { item: OfflineMathHelperRequest }) {
  const tone = item.status === 'READY'
    ? '#2e7d32'
    : item.status === 'FAILED'
      ? '#a33b20'
      : '#8a4b2a';
  const text = item.status === 'READY' && item.viewedAt
    ? 'READY · VIEWED'
    : item.status;

  return (
    <span style={{ padding: '4px 8px', borderRadius: 999, fontSize: 11, letterSpacing: '0.06em', color: tone, background: `${tone}14` }}>
      {text}
    </span>
  );
}

function DetailBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <span className="stitch-inline-note">{label}</span>
      <div style={{ color: 'var(--stitch-ink, #1a2436)', lineHeight: 1.6 }}>{children}</div>
    </div>
  );
}

function summarizeRequest(item: OfflineMathHelperRequest) {
  if (item.question?.trim()) return item.question.trim();
  if (item.uploadNames.length === 1) return item.uploadNames[0];
  if (item.uploadNames.length > 1) return `${item.uploadCount} files queued for OCR review`;
  return 'Offline request';
}

function cleanMathText(text: string) {
  return text.replace(/\\([()[\]])/g, '\\$1');
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
