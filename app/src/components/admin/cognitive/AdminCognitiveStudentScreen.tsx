import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { get } from '../../../lib/api';
import { FullTextBlock, ReviewShell, ReviewTable } from '../review/ReviewShell';

type ChapterMeta = { chapterCode: string; titleEn: string; grade: number };

type Summary = {
  user: { id: string; name: string | null; email: string; gradeLevel: string | null };
  conceptDeltaCount: number;
  activeMisconceptionCount: number;
  activeStrengthCount: number;
  patternCount: number;
  chapters: ChapterMeta[];
};

type MasteryResponse = {
  chapterCode: string | null;
  concepts: Array<{
    bucketType: 'CONCEPT';
    bucketId: string;
    conceptCode: string;
    name: string;
    chapterCode: string | null;
    mastery: number;
    confidence: number;
    evidenceCount: number;
    supportCount: number;
    refuteCount: number;
    lastReason: string | null;
    updatedAt: string;
  }>;
  misconceptions: Array<{
    bucketType: 'MISCONCEPTION';
    bucketId: string;
    code: string;
    label: string;
    activation: number;
    status: string;
    evidenceCount: number;
    lastReason: string | null;
    updatedAt: string;
  }>;
  strengths: Array<{
    bucketType: 'STRENGTH';
    bucketId: string;
    code: string;
    label: string;
    activation: number;
    evidenceCount: number;
    lastReason: string | null;
    updatedAt: string;
  }>;
};

type EvidenceResponse = {
  bucketType: string;
  bucketId: string;
  deltas: Array<{
    id: string;
    beforeValue: number;
    afterValue: number;
    delta: number;
    reasonCode: string;
    reasonText: string;
    description: string;
    createdAt: string;
    evidenceLinks: Array<{
      id: string;
      polarity?: string;
      reasonCode?: string;
      reasonText?: string;
      seo?: Array<{
        family: string;
        dimension: string;
        value: string;
        confidence: number;
        rawNote?: string | null;
      }>;
    }>;
  }>;
  links: Array<{
    id: string;
    polarity: string;
    reasonCode: string;
    reasonText: string;
    confidence: number;
    applied: boolean;
    needsReview: boolean;
    createdAt: string;
    seo: Array<{
      family: string;
      dimension: string;
      value: string;
      confidence: number;
      rawNote?: string | null;
    }>;
  }>;
};

type WorkingMemoryItem = {
  memoryType: string;
  targetType: string;
  targetId: string;
  claim: string;
  status: string;
  trend: string;
  confidence: number;
  evidenceCount: number;
  chapterCode?: string | null;
  lastSeenAt?: string;
};

type MemoryResponse = {
  chapterCode: string | null;
  unresolvedChapter?: boolean;
  tier2Note: {
    id: string;
    noteText: string;
    generatedAt: string;
    sourceConsolidationIds: string[];
  } | null;
  patterns: Array<{
    id: string;
    patternType: string;
    relatedIds: string[];
    occurrenceCount: number;
    confidence: number;
    sourceEpisodeIds: string[];
    updatedAt: string;
  }>;
  cursor: {
    episodesSinceLastScan: number;
    lastScanAt: string | null;
    lastEpisodeAt?: string | null;
  } | null;
  workingMemory?: {
    state: {
      global: {
        activePriorities: WorkingMemoryItem[];
        recentStrengths: WorkingMemoryItem[];
        recentLearningChanges: string[];
      };
      chapters: Record<
        string,
        {
          chapterCode: string;
          title: string;
          activeWeaknesses: WorkingMemoryItem[];
          activeMisconceptions: WorkingMemoryItem[];
          strengths: WorkingMemoryItem[];
          trend: string;
          lastActivityAt: string | null;
        }
      >;
      teachingContext: {
        topPriorities: WorkingMemoryItem[];
        recommendedDifficulty: string | null;
        recommendedFocus: string[];
      };
    };
    sourceSubmissionId: string | null;
    version: string;
    updatedAt: string | null;
  };
};

type SelectedBucket = {
  bucketType: 'CONCEPT' | 'MISCONCEPTION' | 'STRENGTH';
  bucketId: string;
  label: string;
};

type Tab = 'mastery' | 'evidence' | 'memory';

export function AdminCognitiveStudentScreen() {
  const { userId = '' } = useParams();
  const [tab, setTab] = useState<Tab>('mastery');
  const [chapterCode, setChapterCode] = useState<string>('');
  const [memoryChapter, setMemoryChapter] = useState<string>('');
  const [selected, setSelected] = useState<SelectedBucket | null>(null);

  const summary = useQuery({
    queryKey: ['admin-cognitive-student', userId],
    queryFn: () => get<Summary>(`/admin/cognitive/students/${userId}`),
    enabled: !!userId,
  });

  useEffect(() => {
    if (!summary.data?.chapters?.length) return;
    // Memory requires a concrete chapter; default once when chapters arrive.
    if (!memoryChapter) setMemoryChapter(summary.data.chapters[0].chapterCode);
  }, [summary.data, memoryChapter]);

  const mastery = useQuery({
    queryKey: ['admin-cognitive-mastery', userId, chapterCode],
    queryFn: () =>
      get<MasteryResponse>(
        `/admin/cognitive/students/${userId}/mastery${
          chapterCode ? `?chapterCode=${encodeURIComponent(chapterCode)}` : ''
        }`,
      ),
    enabled: !!userId && tab === 'mastery',
  });

  const evidence = useQuery({
    queryKey: ['admin-cognitive-evidence', userId, selected?.bucketType, selected?.bucketId],
    queryFn: () =>
      get<EvidenceResponse>(
        `/admin/cognitive/students/${userId}/evidence?bucketType=${selected!.bucketType}&bucketId=${encodeURIComponent(selected!.bucketId)}`,
      ),
    enabled: !!userId && !!selected && tab === 'evidence',
  });

  const memory = useQuery({
    queryKey: ['admin-cognitive-memory', userId, memoryChapter],
    queryFn: () =>
      get<MemoryResponse>(
        `/admin/cognitive/students/${userId}/memory${
          memoryChapter ? `?chapterCode=${encodeURIComponent(memoryChapter)}` : ''
        }`,
      ),
    enabled: !!userId && tab === 'memory',
  });

  const title = useMemo(() => {
    const u = summary.data?.user;
    if (!u) return 'Student';
    return u.name ? `${u.name}` : u.email;
  }, [summary.data]);

  const selectBucket = (bucket: SelectedBucket) => {
    setSelected(bucket);
    setTab('evidence');
  };

  return (
    <ReviewShell
      crumbs={[
        { label: 'Cognitive / Personalization', to: '/app/admin/cognitive' },
        { label: title },
      ]}
      title={title}
    >
      {summary.isLoading ? <p className="admin-review__muted">Loading…</p> : null}
      {summary.error ? <p className="admin-review__muted">Failed to load student.</p> : null}

      {summary.data ? (
        <>
          <p className="admin-review__meta">
            {summary.data.user.email}
            {summary.data.user.gradeLevel ? ` · ${summary.data.user.gradeLevel}` : ''}
            {' · '}
            concept deltas {summary.data.conceptDeltaCount}
            {' · '}
            miscs {summary.data.activeMisconceptionCount}
            {' · '}
            strengths {summary.data.activeStrengthCount}
            {' · '}
            patterns {summary.data.patternCount}
          </p>

          <div className="admin-review__tabs">
            {(
              [
                ['mastery', 'Mastery'],
                ['evidence', 'Evidence'],
                ['memory', 'Memory'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`admin-review__tab${tab === id ? ' admin-review__tab--active' : ''}`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'mastery' ? (
            <section className="admin-review__block">
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
                <label style={{ fontSize: 13 }}>
                  Chapter{' '}
                  <select
                    value={chapterCode}
                    onChange={(e) => setChapterCode(e.target.value)}
                    style={{ marginLeft: 6, padding: '4px 8px' }}
                  >
                    <option value="">All touched chapters</option>
                    {summary.data.chapters.map((c) => (
                      <option key={c.chapterCode} value={c.chapterCode}>
                        {c.titleEn} ({c.chapterCode})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {mastery.isLoading ? <p className="admin-review__muted">Loading mastery…</p> : null}
              {mastery.error ? <p className="admin-review__muted">Failed to load mastery.</p> : null}

              {mastery.data ? (
                <>
                  <h2 className="admin-review__block-title">Concepts (delta from 0.5)</h2>
                  <ReviewTable
                    headers={[
                      'Code',
                      'Name',
                      'Mastery',
                      'Evidence',
                      'Support/Refute',
                      'Last reason',
                      'Updated',
                    ]}
                  >
                    {mastery.data.concepts.map((c) => (
                      <tr
                        key={c.bucketId}
                        style={{ cursor: 'pointer' }}
                        onClick={() =>
                          selectBucket({
                            bucketType: 'CONCEPT',
                            bucketId: c.bucketId,
                            label: c.conceptCode,
                          })
                        }
                      >
                        <td>{c.conceptCode}</td>
                        <td>{c.name}</td>
                        <td>{c.mastery.toFixed(3)}</td>
                        <td>{c.evidenceCount}</td>
                        <td>
                          {c.supportCount}/{c.refuteCount}
                        </td>
                        <td className="admin-review__muted">{c.lastReason ?? '—'}</td>
                        <td className="admin-review__muted">
                          {new Date(c.updatedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                    {!mastery.data.concepts.length ? (
                      <tr>
                        <td colSpan={7} className="admin-review__muted">
                          No concept deltas in this filter.
                        </td>
                      </tr>
                    ) : null}
                  </ReviewTable>

                  <h2 className="admin-review__block-title" style={{ marginTop: 20 }}>
                    Misconceptions (activation &gt; 0)
                  </h2>
                  <ReviewTable headers={['Code', 'Label', 'Activation', 'Status', 'Evidence', 'Updated']}>
                    {mastery.data.misconceptions.map((m) => (
                      <tr
                        key={m.bucketId}
                        style={{ cursor: 'pointer' }}
                        onClick={() =>
                          selectBucket({
                            bucketType: 'MISCONCEPTION',
                            bucketId: m.bucketId,
                            label: m.code,
                          })
                        }
                      >
                        <td>{m.code}</td>
                        <td>{m.label}</td>
                        <td>{m.activation.toFixed(3)}</td>
                        <td>{m.status}</td>
                        <td>{m.evidenceCount}</td>
                        <td className="admin-review__muted">
                          {new Date(m.updatedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                    {!mastery.data.misconceptions.length ? (
                      <tr>
                        <td colSpan={6} className="admin-review__muted">
                          No active misconceptions in this filter.
                        </td>
                      </tr>
                    ) : null}
                  </ReviewTable>

                  <h2 className="admin-review__block-title" style={{ marginTop: 20 }}>
                    Strengths (activation &gt; 0)
                  </h2>
                  <ReviewTable headers={['Code', 'Label', 'Activation', 'Evidence', 'Updated']}>
                    {mastery.data.strengths.map((s) => (
                      <tr
                        key={s.bucketId}
                        style={{ cursor: 'pointer' }}
                        onClick={() =>
                          selectBucket({
                            bucketType: 'STRENGTH',
                            bucketId: s.bucketId,
                            label: s.code,
                          })
                        }
                      >
                        <td>{s.code}</td>
                        <td>{s.label}</td>
                        <td>{s.activation.toFixed(3)}</td>
                        <td>{s.evidenceCount}</td>
                        <td className="admin-review__muted">
                          {new Date(s.updatedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                    {!mastery.data.strengths.length ? (
                      <tr>
                        <td colSpan={5} className="admin-review__muted">
                          No active strengths in this filter.
                        </td>
                      </tr>
                    ) : null}
                  </ReviewTable>
                </>
              ) : null}
            </section>
          ) : null}

          {tab === 'evidence' ? (
            <section className="admin-review__block">
              {!selected ? (
                <p className="admin-review__muted">
                  Select a concept, misconception, or strength from the Mastery tab to inspect evidence.
                </p>
              ) : (
                <>
                  <p className="admin-review__meta">
                    Selected: {selected.bucketType} · {selected.label} ({selected.bucketId})
                  </p>
                  {evidence.isLoading ? <p className="admin-review__muted">Loading evidence…</p> : null}
                  {evidence.error ? <p className="admin-review__muted">Failed to load evidence.</p> : null}
                  {evidence.data ? (
                    <>
                      <h2 className="admin-review__block-title">Bucket deltas</h2>
                      <ReviewTable
                        headers={['When', 'Before → After', 'Δ', 'Reason', 'SEO snippets']}
                      >
                        {evidence.data.deltas.map((d) => (
                          <tr key={d.id}>
                            <td className="admin-review__muted">
                              {new Date(d.createdAt).toLocaleString()}
                            </td>
                            <td>
                              {d.beforeValue.toFixed(3)} → {d.afterValue.toFixed(3)}
                            </td>
                            <td>{d.delta.toFixed(3)}</td>
                            <td>
                              <div>{d.reasonCode}</div>
                              <div className="admin-review__muted">{d.description}</div>
                            </td>
                            <td className="admin-review__muted">
                              {d.evidenceLinks
                                .flatMap((l) => l.seo ?? [])
                                .slice(0, 6)
                                .map((s) => `${s.family}.${s.dimension}=${s.value}`)
                                .join('; ') || '—'}
                            </td>
                          </tr>
                        ))}
                        {!evidence.data.deltas.length ? (
                          <tr>
                            <td colSpan={5} className="admin-review__muted">
                              No deltas for this bucket.
                            </td>
                          </tr>
                        ) : null}
                      </ReviewTable>

                      <h2 className="admin-review__block-title" style={{ marginTop: 20 }}>
                        Evidence links
                      </h2>
                      {evidence.data.links.map((link) => (
                        <div key={link.id} className="admin-review__question">
                          <div className="admin-review__meta">
                            {link.polarity} · {link.reasonCode} · conf {link.confidence.toFixed(2)} ·{' '}
                            {link.applied ? 'applied' : 'not applied'}
                            {link.needsReview ? ' · needs review' : ''}
                          </div>
                          <p style={{ margin: '0 0 8px', fontSize: 13 }}>{link.reasonText}</p>
                          <div className="admin-review__muted" style={{ fontSize: 12 }}>
                            {link.seo.length
                              ? link.seo
                                  .map((s) => `${s.family}.${s.dimension}=${s.value}`)
                                  .join('; ')
                              : 'No SEO rows linked.'}
                          </div>
                        </div>
                      ))}
                      {!evidence.data.links.length ? (
                        <p className="admin-review__muted">No evidence links for this bucket.</p>
                      ) : null}
                    </>
                  ) : null}
                </>
              )}
            </section>
          ) : null}

          {tab === 'memory' ? (
            <section className="admin-review__block">
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
                <label style={{ fontSize: 13 }}>
                  Chapter{' '}
                  <select
                    value={memoryChapter}
                    onChange={(e) => setMemoryChapter(e.target.value)}
                    style={{ marginLeft: 6, padding: '4px 8px' }}
                  >
                    {!summary.data.chapters.length ? (
                      <option value="">No chapters touched</option>
                    ) : null}
                    {summary.data.chapters.map((c) => (
                      <option key={c.chapterCode} value={c.chapterCode}>
                        {c.titleEn} ({c.chapterCode})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {memory.isLoading ? <p className="admin-review__muted">Loading memory…</p> : null}
              {memory.error ? <p className="admin-review__muted">Failed to load memory.</p> : null}

              {memory.data ? (
                <>
                  <h2 className="admin-review__block-title">Working Memory (current state)</h2>
                  {memory.data.workingMemory?.updatedAt ? (
                    <p className="admin-review__meta">
                      Updated {new Date(memory.data.workingMemory.updatedAt).toLocaleString()}
                      {memory.data.workingMemory.sourceSubmissionId
                        ? ` · source ${memory.data.workingMemory.sourceSubmissionId.slice(0, 8)}…`
                        : ''}
                      {memory.data.workingMemory.state.teachingContext.recommendedDifficulty
                        ? ` · recommended difficulty ${memory.data.workingMemory.state.teachingContext.recommendedDifficulty}`
                        : ''}
                    </p>
                  ) : (
                    <p className="admin-review__muted">No working memory yet for this student.</p>
                  )}

                  {memory.data.workingMemory?.state.teachingContext.recommendedFocus?.length ? (
                    <p className="admin-review__meta">
                      Focus:{' '}
                      {memory.data.workingMemory.state.teachingContext.recommendedFocus.join(', ')}
                    </p>
                  ) : null}

                  <h3 className="admin-review__block-title">Global priorities</h3>
                  <ReviewTable headers={['Claim', 'Status', 'Trend', 'Conf', 'Evidence', 'Chapter']}>
                    {(memory.data.workingMemory?.state.global.activePriorities ?? []).map((item) => (
                      <tr key={`${item.memoryType}-${item.targetId}`}>
                        <td>{item.claim}</td>
                        <td>{item.status}</td>
                        <td>{item.trend}</td>
                        <td>{item.confidence.toFixed(2)}</td>
                        <td>{item.evidenceCount}</td>
                        <td className="admin-review__muted">{item.chapterCode ?? '—'}</td>
                      </tr>
                    ))}
                    {!(memory.data.workingMemory?.state.global.activePriorities ?? []).length ? (
                      <tr>
                        <td colSpan={6} className="admin-review__muted">
                          No active priorities.
                        </td>
                      </tr>
                    ) : null}
                  </ReviewTable>

                  <h3 className="admin-review__block-title">Recent strengths</h3>
                  <ReviewTable headers={['Claim', 'Status', 'Conf', 'Evidence']}>
                    {(memory.data.workingMemory?.state.global.recentStrengths ?? []).map((item) => (
                      <tr key={`str-${item.targetId}`}>
                        <td>{item.claim}</td>
                        <td>{item.status}</td>
                        <td>{item.confidence.toFixed(2)}</td>
                        <td>{item.evidenceCount}</td>
                      </tr>
                    ))}
                    {!(memory.data.workingMemory?.state.global.recentStrengths ?? []).length ? (
                      <tr>
                        <td colSpan={4} className="admin-review__muted">
                          No recent strengths.
                        </td>
                      </tr>
                    ) : null}
                  </ReviewTable>

                  {memoryChapter && memory.data.workingMemory?.state.chapters[memoryChapter] ? (
                    <>
                      <h3 className="admin-review__block-title">
                        Chapter: {memory.data.workingMemory.state.chapters[memoryChapter].title}{' '}
                        <span className="admin-review__muted">
                          ({memory.data.workingMemory.state.chapters[memoryChapter].trend})
                        </span>
                      </h3>
                      <ReviewTable headers={['Type', 'Claim', 'Status', 'Trend', 'Conf', 'Evidence']}>
                        {[
                          ...memory.data.workingMemory.state.chapters[memoryChapter].activeWeaknesses,
                          ...memory.data.workingMemory.state.chapters[memoryChapter]
                            .activeMisconceptions,
                          ...memory.data.workingMemory.state.chapters[memoryChapter].strengths,
                        ].map((item) => (
                          <tr key={`${item.memoryType}-${item.targetId}-ch`}>
                            <td>{item.memoryType}</td>
                            <td>{item.claim}</td>
                            <td>{item.status}</td>
                            <td>{item.trend}</td>
                            <td>{item.confidence.toFixed(2)}</td>
                            <td>{item.evidenceCount}</td>
                          </tr>
                        ))}
                      </ReviewTable>
                    </>
                  ) : null}

                  <p className="admin-review__meta" style={{ marginTop: 16 }}>
                    Cursor (internal): episodes since scan{' '}
                    {memory.data.cursor?.episodesSinceLastScan ?? '—'}
                    {memory.data.cursor?.lastScanAt
                      ? ` · last scan ${new Date(memory.data.cursor.lastScanAt).toLocaleString()}`
                      : ' · never scanned'}
                  </p>

                  {memory.data.tier2Note ? (
                    <FullTextBlock
                      label={`Legacy Tier 2 note (${new Date(memory.data.tier2Note.generatedAt).toLocaleString()})`}
                      text={memory.data.tier2Note.noteText}
                    />
                  ) : (
                    <p className="admin-review__muted">No legacy Tier 2 note for this chapter.</p>
                  )}

                  <h2 className="admin-review__block-title">Internal frequency patterns</h2>
                  <ReviewTable
                    headers={['Type', 'Related', 'Count', 'Confidence', 'Episodes', 'Updated']}
                  >
                    {memory.data.patterns.map((p) => (
                      <tr key={p.id}>
                        <td>{p.patternType}</td>
                        <td>{p.relatedIds.join(', ') || '—'}</td>
                        <td>{p.occurrenceCount}</td>
                        <td>{p.confidence.toFixed(2)}</td>
                        <td className="admin-review__muted">{p.sourceEpisodeIds.length}</td>
                        <td className="admin-review__muted">
                          {new Date(p.updatedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                    {!memory.data.patterns.length ? (
                      <tr>
                        <td colSpan={6} className="admin-review__muted">
                          No consolidated patterns for this chapter.
                        </td>
                      </tr>
                    ) : null}
                  </ReviewTable>
                </>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}
    </ReviewShell>
  );
}
