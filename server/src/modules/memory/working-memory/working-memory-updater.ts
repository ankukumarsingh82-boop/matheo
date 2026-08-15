import {
  WORKING_MEMORY_MAX_ACTIVE_ITEMS,
  WORKING_MEMORY_STALE_DAYS,
  emptyWorkingMemoryState,
  templateClaim,
  type WorkingMemoryChapterState,
  type WorkingMemoryItem,
  type WorkingMemoryItemType,
  type WorkingMemorySignal,
  type WorkingMemoryState,
  type WorkingMemoryStatus,
} from './working-memory.types';

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function itemKey(item: Pick<WorkingMemoryItem, 'targetType' | 'targetId' | 'memoryType'>): string {
  return `${item.memoryType}:${item.targetType}:${item.targetId}`;
}

function memoryTypeForTarget(
  targetType: WorkingMemorySignal['targetType'],
  polarity: WorkingMemorySignal['polarity'],
): WorkingMemoryItemType | null {
  if (targetType === 'misconception') return polarity === 'refute' ? 'misconception' : null;
  if (targetType === 'strength') return polarity === 'support' ? 'strength' : null;
  // concept/skill: refute → weakness, support → strength signal (improving)
  if (polarity === 'refute') return 'weakness';
  return null; // support on concept/skill handled as improvement against existing weakness
}

function applyRefuteOrStrength(
  existing: WorkingMemoryItem | undefined,
  signal: WorkingMemorySignal,
  memoryType: WorkingMemoryItemType,
  nowIso: string,
): WorkingMemoryItem {
  const baseCount = existing?.evidenceCount ?? 0;
  const evidenceCount = baseCount + 1;
  const recentEvidenceCount = (existing?.recentEvidenceCount ?? 0) + 1;
  const sourceAttemptIds = [
    ...new Set([...(existing?.sourceAttemptIds ?? []), signal.attemptId]),
  ].slice(-20);
  const sourceSubmissionIds = [
    ...new Set([...(existing?.sourceSubmissionIds ?? []), signal.submissionId]),
  ].slice(-10);

  let status: WorkingMemoryStatus = 'emerging';
  let confidence = 0.5;
  let trend: WorkingMemoryItem['trend'] = memoryType === 'strength' ? 'positive' : 'negative';

  if (memoryType === 'strength') {
    status = evidenceCount >= 3 ? 'active' : evidenceCount >= 2 ? 'active' : 'emerging';
    confidence = clamp01(0.45 + 0.1 * Math.min(evidenceCount, 5));
    trend = 'positive';
  } else if (evidenceCount === 1) {
    status = 'emerging';
    confidence = 0.5;
    trend = 'negative';
  } else if (evidenceCount === 2) {
    status = 'active';
    confidence = 0.72;
    trend = 'negative';
  } else {
    status = 'active';
    confidence = clamp01(0.78 + (signal.patternBoost ? 0.08 : 0) + 0.02 * Math.min(evidenceCount - 3, 4));
    trend = 'negative';
  }

  if (existing?.status === 'improving' || existing?.status === 'stable' || existing?.status === 'resolved') {
    // Relapse
    status = evidenceCount >= 2 ? 'active' : 'emerging';
    trend = 'negative';
    confidence = clamp01(Math.max(existing.confidence, confidence));
  }

  return {
    memoryType,
    targetType: signal.targetType,
    targetId: signal.targetId,
    claim: templateClaim(memoryType, signal.label),
    status,
    trend,
    confidence,
    evidenceCount,
    recentEvidenceCount,
    firstSeenAt: existing?.firstSeenAt ?? nowIso,
    lastSeenAt: nowIso,
    sourceAttemptIds,
    sourceSubmissionIds,
    chapterCode: signal.chapterCode,
  };
}

function applySupportOnWeakness(
  existing: WorkingMemoryItem,
  signal: WorkingMemorySignal,
  nowIso: string,
): WorkingMemoryItem {
  const sourceAttemptIds = [
    ...new Set([...existing.sourceAttemptIds, signal.attemptId]),
  ].slice(-20);
  const sourceSubmissionIds = [
    ...new Set([...existing.sourceSubmissionIds, signal.submissionId]),
  ].slice(-10);

  let status: WorkingMemoryStatus = existing.status;
  if (existing.status === 'emerging' || existing.status === 'active') {
    status = 'improving';
  } else if (existing.status === 'improving') {
    status = 'stable';
  } else if (existing.status === 'stable') {
    status = 'resolved';
  }

  return {
    ...existing,
    status,
    trend: 'positive',
    confidence: clamp01(existing.confidence * 0.95),
    recentEvidenceCount: Math.max(0, existing.recentEvidenceCount - 1),
    lastSeenAt: nowIso,
    sourceAttemptIds,
    sourceSubmissionIds,
  };
}

function markStale(items: WorkingMemoryItem[], now: Date): WorkingMemoryItem[] {
  const cutoff = now.getTime() - WORKING_MEMORY_STALE_DAYS * 24 * 60 * 60 * 1000;
  return items.map((item) => {
    if (item.status === 'resolved' || item.status === 'stale') return item;
    const last = Date.parse(item.lastSeenAt);
    if (Number.isFinite(last) && last < cutoff && (item.status === 'active' || item.status === 'emerging')) {
      return { ...item, status: 'stale' as const, trend: 'flat' as const };
    }
    return item;
  });
}

function chapterTrend(items: WorkingMemoryItem[]): WorkingMemoryChapterState['trend'] {
  const hot = items.filter((i) =>
    ['emerging', 'active', 'improving'].includes(i.status),
  );
  if (!hot.length) return 'unknown';
  const neg = hot.filter((i) => i.trend === 'negative').length;
  const pos = hot.filter((i) => i.trend === 'positive').length;
  if (neg && pos) return 'mixed';
  if (neg) return 'declining';
  if (pos) return 'improving';
  return 'stable';
}

function pruneItems(items: WorkingMemoryItem[], max: number): WorkingMemoryItem[] {
  const rank = (s: WorkingMemoryStatus): number => {
    switch (s) {
      case 'active':
        return 0;
      case 'emerging':
        return 1;
      case 'improving':
        return 2;
      case 'stable':
        return 3;
      case 'resolved':
        return 4;
      case 'stale':
        return 5;
      default:
        return 6;
    }
  };
  return [...items]
    .sort((a, b) => {
      const rd = rank(a.status) - rank(b.status);
      if (rd !== 0) return rd;
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      return Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt);
    })
    .slice(0, max);
}

function rebuildGlobal(state: WorkingMemoryState): WorkingMemoryState {
  const all: WorkingMemoryItem[] = [];
  for (const ch of Object.values(state.chapters)) {
    all.push(...ch.activeWeaknesses, ...ch.activeMisconceptions, ...ch.strengths);
  }

  const priorities = pruneItems(
    all.filter(
      (i) =>
        (i.memoryType === 'weakness' || i.memoryType === 'misconception') &&
        ['emerging', 'active', 'improving'].includes(i.status),
    ),
    8,
  );
  const strengths = pruneItems(
    all.filter((i) => i.memoryType === 'strength' && i.status !== 'stale'),
    5,
  );

  const changes: string[] = [];
  for (const p of priorities.slice(0, 3)) {
    changes.push(`${p.status}: ${p.claim}`);
  }

  const topPriorities = priorities.slice(0, 3);
  const focusTitles = [
    ...new Set(
      topPriorities
        .map((p) => (p.chapterCode ? state.chapters[p.chapterCode]?.title : null))
        .filter((t): t is string => !!t),
    ),
  ];

  let recommendedDifficulty: WorkingMemoryState['teachingContext']['recommendedDifficulty'] = null;
  if (topPriorities.some((p) => p.status === 'active' && p.confidence >= 0.8)) {
    recommendedDifficulty = 'easy';
  } else if (topPriorities.some((p) => p.status === 'emerging' || p.status === 'active')) {
    recommendedDifficulty = 'medium';
  } else if (topPriorities.some((p) => p.status === 'improving')) {
    recommendedDifficulty = 'medium';
  }

  return {
    ...state,
    global: {
      activePriorities: priorities,
      recentStrengths: strengths,
      recentLearningChanges: changes,
    },
    teachingContext: {
      topPriorities,
      recommendedDifficulty,
      recommendedFocus: focusTitles,
    },
  };
}

/**
 * Pure deterministic updater: apply signals onto existing working memory state.
 */
export function applyWorkingMemorySignals(
  previous: WorkingMemoryState | null | undefined,
  signals: WorkingMemorySignal[],
  now: Date = new Date(),
): WorkingMemoryState {
  const nowIso = now.toISOString();
  const state: WorkingMemoryState = previous
    ? structuredClone(previous)
    : emptyWorkingMemoryState();

  // Ensure chapter shells exist
  for (const s of signals) {
    if (!state.chapters[s.chapterCode]) {
      state.chapters[s.chapterCode] = {
        chapterCode: s.chapterCode,
        title: s.chapterTitle,
        activeWeaknesses: [],
        activeMisconceptions: [],
        strengths: [],
        trend: 'unknown',
        lastActivityAt: null,
      };
    } else if (s.chapterTitle) {
      state.chapters[s.chapterCode].title = s.chapterTitle;
    }
  }

  for (const signal of signals) {
    const chapter = state.chapters[signal.chapterCode];
    chapter.lastActivityAt = nowIso;

    if (signal.polarity === 'support' && (signal.targetType === 'concept' || signal.targetType === 'skill')) {
      const idx = chapter.activeWeaknesses.findIndex(
        (w) => w.targetType === signal.targetType && w.targetId === signal.targetId,
      );
      if (idx >= 0) {
        chapter.activeWeaknesses[idx] = applySupportOnWeakness(
          chapter.activeWeaknesses[idx],
          signal,
          nowIso,
        );
      }
      continue;
    }

    const memoryType = memoryTypeForTarget(signal.targetType, signal.polarity);
    if (!memoryType) continue;

    const list =
      memoryType === 'misconception'
        ? chapter.activeMisconceptions
        : memoryType === 'strength'
          ? chapter.strengths
          : chapter.activeWeaknesses;

    const idx = list.findIndex(
      (i) => i.targetType === signal.targetType && i.targetId === signal.targetId,
    );
    const next = applyRefuteOrStrength(
      idx >= 0 ? list[idx] : undefined,
      signal,
      memoryType,
      nowIso,
    );
    if (idx >= 0) list[idx] = next;
    else list.push(next);
  }

  // Stale + prune per chapter, then global rebuild
  for (const ch of Object.values(state.chapters)) {
    ch.activeWeaknesses = pruneItems(markStale(ch.activeWeaknesses, now), 12);
    ch.activeMisconceptions = pruneItems(markStale(ch.activeMisconceptions, now), 8);
    ch.strengths = pruneItems(markStale(ch.strengths, now), 8);
    ch.trend = chapterTrend([
      ...ch.activeWeaknesses,
      ...ch.activeMisconceptions,
      ...ch.strengths,
    ]);
  }

  const rebuilt = rebuildGlobal(state);

  // Hard cap total hot items across chapters
  const hotCount =
    rebuilt.global.activePriorities.length + rebuilt.global.recentStrengths.length;
  if (hotCount > WORKING_MEMORY_MAX_ACTIVE_ITEMS) {
    rebuilt.global.activePriorities = pruneItems(
      rebuilt.global.activePriorities,
      Math.min(20, WORKING_MEMORY_MAX_ACTIVE_ITEMS),
    );
    rebuilt.global.recentStrengths = pruneItems(
      rebuilt.global.recentStrengths,
      Math.min(10, WORKING_MEMORY_MAX_ACTIVE_ITEMS - rebuilt.global.activePriorities.length),
    );
  }

  void itemKey; // keep helper available for tests/debug
  return rebuilt;
}
