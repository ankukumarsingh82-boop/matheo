import { readGradingRecoveryAttempts } from './grading-recovery.util';

describe('readGradingRecoveryAttempts', () => {
  it('returns 0 for missing or invalid summary', () => {
    expect(readGradingRecoveryAttempts(null)).toBe(0);
    expect(readGradingRecoveryAttempts(undefined)).toBe(0);
    expect(readGradingRecoveryAttempts({})).toBe(0);
    expect(readGradingRecoveryAttempts({ gradingError: 'x' })).toBe(0);
    expect(readGradingRecoveryAttempts({ recoveryAttempts: -1 })).toBe(0);
  });

  it('reads finite non-negative attempt counts', () => {
    expect(readGradingRecoveryAttempts({ recoveryAttempts: 1 })).toBe(1);
    expect(readGradingRecoveryAttempts({ recoveryAttempts: 2 })).toBe(2);
    expect(readGradingRecoveryAttempts({ recoveryAttempts: '3' })).toBe(3);
  });
});
