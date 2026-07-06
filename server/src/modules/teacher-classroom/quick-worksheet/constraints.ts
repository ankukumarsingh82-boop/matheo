import type { KbQuestionRow } from '../../kb/kb.types';
import type { PlannerContext } from './types';

export function canUseCandidate(candidate: KbQuestionRow, context: PlannerContext): boolean {
  if (context.usedQuestionIds.has(candidate.id)) return false;
  if (
    candidate.duplicateCluster != null &&
    context.usedDuplicateClusters.has(candidate.duplicateCluster)
  ) {
    return false;
  }
  if (candidate.reasoningGraph) {
    const count = context.reasoningGraphCounts.get(candidate.reasoningGraph) ?? 0;
    if (count >= 2) return false;
  }
  return true;
}

export function markCandidateUsed(candidate: KbQuestionRow, context: PlannerContext) {
  context.usedQuestionIds.add(candidate.id);
  if (candidate.duplicateCluster != null) {
    context.usedDuplicateClusters.add(candidate.duplicateCluster);
  }
  if (candidate.reasoningGraph) {
    context.reasoningGraphCounts.set(
      candidate.reasoningGraph,
      (context.reasoningGraphCounts.get(candidate.reasoningGraph) ?? 0) + 1,
    );
  }
}
