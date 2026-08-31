import { kbQuestionLatexFailed } from '../latex-render-gate';
import type { KbQuestionRow } from '../../kb/kb.types';
import type { PlannerContext } from './types';

/** Ingest placeholder — not a real solution graph. Do not cap uniqueness on it. */
export const PLACEHOLDER_REASONING_GRAPH = 'worksheet_simple_ontology';

export function effectiveReasoningGraph(graph: string | null | undefined): string | null {
  const value = graph?.trim();
  if (!value) return null;
  if (value.toLowerCase() === PLACEHOLDER_REASONING_GRAPH) return null;
  return value;
}

export function canUseCandidate(candidate: KbQuestionRow, context: PlannerContext): boolean {
  if (kbQuestionLatexFailed(candidate)) return false;
  if (context.usedQuestionIds.has(candidate.id)) return false;
  if (
    candidate.duplicateCluster != null &&
    candidate.duplicateCluster !== 0 &&
    context.usedDuplicateClusters.has(candidate.duplicateCluster)
  ) {
    return false;
  }
  const graph = effectiveReasoningGraph(candidate.reasoningGraph);
  if (graph) {
    const count = context.reasoningGraphCounts.get(graph) ?? 0;
    if (count >= 2) return false;
  }
  return true;
}

export function markCandidateUsed(candidate: KbQuestionRow, context: PlannerContext) {
  context.usedQuestionIds.add(candidate.id);
  if (candidate.duplicateCluster != null && candidate.duplicateCluster !== 0) {
    context.usedDuplicateClusters.add(candidate.duplicateCluster);
  }
  const graph = effectiveReasoningGraph(candidate.reasoningGraph);
  if (graph) {
    context.reasoningGraphCounts.set(graph, (context.reasoningGraphCounts.get(graph) ?? 0) + 1);
  }
}
