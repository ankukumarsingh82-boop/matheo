import { collectReadyDiagramCaption } from './grading-setup.mapper';

export type QuickDiagramDescribeAction = 'keep-kb' | 'skip-empty' | 'describe';

function isQuickGenerateQuestion(
  metadata: Record<string, unknown>,
  questionRef?: string | null,
): boolean {
  if (metadata.mode === 'quick' || metadata.mode === 'custom-select' || metadata.dumpAllNewIngest === true) return true;
  return Boolean(questionRef?.trim());
}

/** Quick Generate uses KB diagram_description only; uploaded worksheets still GPT-describe. */
export function quickDiagramDescribeAction(args: {
  metadata: Record<string, unknown>;
  questionRef?: string | null;
}): QuickDiagramDescribeAction {
  if (!isQuickGenerateQuestion(args.metadata, args.questionRef)) return 'describe';
  return collectReadyDiagramCaption(args.metadata) ? 'keep-kb' : 'skip-empty';
}
