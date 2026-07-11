/** Read boot-recovery attempt count stored on AssignmentSubmission.gradingSummary. */
export function readGradingRecoveryAttempts(summary: unknown): number {
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) return 0;
  const raw = (summary as Record<string, unknown>).recoveryAttempts;
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}
