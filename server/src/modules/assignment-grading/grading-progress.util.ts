export type GradingProgressState = {
  node: string;
  label: string;
  markedCount?: number;
  totalCount?: number;
  startedAt: string;
};

const STAGE_LABELS: Record<string, string> = {
  queue: 'Submission received — joining the grading queue…',
  receive: 'Upload received — starting grading…',
  ocr: 'Reading your answer sheet (OCR)…',
  split: 'Splitting your answers by question…',
  map: 'Matching your work to each question…',
  report: 'Preparing your graded report…',
};

const CORRECTOR_NODE_TO_STAGE: Record<string, string> = {
  ocr_answer_sheet: 'ocr',
  extract_answers: 'split',
  map_answers: 'map',
  mark_answers: 'mark',
};

export function initialGradingProgress(): GradingProgressState {
  return {
    node: 'receive',
    label: STAGE_LABELS.receive,
    markedCount: 0,
    startedAt: new Date().toISOString(),
  };
}

export function gradingProgressFromCorrectorEvent(
  current: GradingProgressState,
  event: { type?: string; node?: string; stage?: string; data?: unknown },
  totalQuestions: number,
): GradingProgressState {
  if (event.type === 'stage' && event.node) {
    const node = CORRECTOR_NODE_TO_STAGE[event.node] ?? current.node;
    if (node === 'mark') {
      const totalCount = totalQuestions > 0 ? totalQuestions : current.totalCount;
      return {
        ...current,
        node,
        label: totalCount
          ? `AI marking ${totalCount} question${totalCount === 1 ? '' : 's'}…`
          : (event.stage ?? STAGE_LABELS.mark),
        totalCount: totalCount ?? undefined,
        markedCount: current.markedCount ?? 0,
      };
    }
    return {
      ...current,
      node,
      label: STAGE_LABELS[node] ?? event.stage ?? current.label,
    };
  }

  if (event.type === 'item_result') {
    const markedCount = (current.markedCount ?? 0) + 1;
    const totalCount = current.totalCount ?? (totalQuestions > 0 ? totalQuestions : undefined);
    return {
      ...current,
      node: 'mark',
      markedCount,
      totalCount,
      label: totalCount
        ? `AI marking question ${markedCount} of ${totalCount}…`
        : `AI marking question ${markedCount}…`,
    };
  }

  if (event.type === 'heartbeat' && typeof event.stage === 'string') {
    return { ...current, label: event.stage };
  }

  return current;
}

export function completedGradingProgress(): GradingProgressState {
  return {
    node: 'report',
    label: STAGE_LABELS.report,
    startedAt: new Date().toISOString(),
  };
}

export function parseGradingProgress(value: unknown): GradingProgressState | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.node !== 'string' || typeof row.label !== 'string') return null;
  return {
    node: row.node,
    label: row.label,
    markedCount: typeof row.markedCount === 'number' ? row.markedCount : undefined,
    totalCount: typeof row.totalCount === 'number' ? row.totalCount : undefined,
    startedAt: typeof row.startedAt === 'string' ? row.startedAt : new Date().toISOString(),
  };
}

export function stageIndexFromProgress(
  progress: GradingProgressState | null | undefined,
  gradingStatus: string | null | undefined,
  stageCount: number,
): number {
  if (gradingStatus === 'COMPLETED') return stageCount - 1;

  const order = ['queue', 'receive', 'ocr', 'split', 'map', 'mark', 'report'];
  if (progress?.node) {
    const index = order.indexOf(progress.node);
    if (index >= 0) {
      // On failure, highlight the stage that was running — do not jump to report.
      if (gradingStatus === 'FAILED') return Math.min(stageCount - 1, index);
      return Math.min(stageCount - 2, index);
    }
  }

  if (gradingStatus === 'FAILED') return stageCount - 1;
  if (gradingStatus === 'PROCESSING') return 2;
  if (gradingStatus === 'QUEUED') return 0;
  return 0;
}
