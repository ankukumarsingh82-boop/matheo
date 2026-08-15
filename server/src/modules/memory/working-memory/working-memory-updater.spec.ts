import { applyWorkingMemorySignals } from './working-memory-updater';
import {
  WORKING_MEMORY_MAX_ACTIVE_ITEMS,
  emptyWorkingMemoryState,
  type WorkingMemorySignal,
} from './working-memory.types';

function signal(partial: Partial<WorkingMemorySignal> & Pick<WorkingMemorySignal, 'targetId' | 'polarity'>): WorkingMemorySignal {
  return {
    chapterCode: partial.chapterCode ?? 'C12-CH05-CONTINUITY-DIFF',
    chapterTitle: partial.chapterTitle ?? 'Continuity and Differentiability',
    attemptId: partial.attemptId ?? `a-${partial.targetId}-${partial.polarity}`,
    submissionId: partial.submissionId ?? 's1',
    observedAt: partial.observedAt ?? '2026-08-11T12:00:00.000Z',
    polarity: partial.polarity,
    targetType: partial.targetType ?? 'concept',
    targetId: partial.targetId,
    label: partial.label ?? 'Advanced Differentiation',
    patternBoost: partial.patternBoost,
  };
}

describe('applyWorkingMemorySignals', () => {
  it('first refute creates emerging weakness', () => {
    const state = applyWorkingMemorySignals(null, [
      signal({ targetId: 'C0136', polarity: 'refute' }),
    ]);
    const item = state.chapters['C12-CH05-CONTINUITY-DIFF'].activeWeaknesses[0];
    expect(item.status).toBe('emerging');
    expect(item.evidenceCount).toBe(1);
    expect(item.claim).toContain('Advanced Differentiation');
    expect(state.global.activePriorities).toHaveLength(1);
  });

  it('second refute promotes to active', () => {
    const first = applyWorkingMemorySignals(null, [
      signal({ targetId: 'C0136', polarity: 'refute', attemptId: 'a1', submissionId: 's1' }),
    ]);
    const second = applyWorkingMemorySignals(first, [
      signal({ targetId: 'C0136', polarity: 'refute', attemptId: 'a2', submissionId: 's2' }),
    ]);
    const item = second.chapters['C12-CH05-CONTINUITY-DIFF'].activeWeaknesses[0];
    expect(item.status).toBe('active');
    expect(item.evidenceCount).toBe(2);
    expect(item.trend).toBe('negative');
  });

  it('support after active moves to improving', () => {
    let state = applyWorkingMemorySignals(null, [
      signal({ targetId: 'C0136', polarity: 'refute', attemptId: 'a1', submissionId: 's1' }),
    ]);
    state = applyWorkingMemorySignals(state, [
      signal({ targetId: 'C0136', polarity: 'refute', attemptId: 'a2', submissionId: 's2' }),
    ]);
    state = applyWorkingMemorySignals(state, [
      signal({ targetId: 'C0136', polarity: 'support', attemptId: 'a3', submissionId: 's3' }),
    ]);
    const item = state.chapters['C12-CH05-CONTINUITY-DIFF'].activeWeaknesses[0];
    expect(item.status).toBe('improving');
    expect(item.trend).toBe('positive');
  });

  it('updates two chapter blocks in one global blob', () => {
    const state = applyWorkingMemorySignals(null, [
      signal({
        targetId: 'C0136',
        polarity: 'refute',
        chapterCode: 'C12-CH05-CONTINUITY-DIFF',
        chapterTitle: 'Continuity',
        attemptId: 'a1',
      }),
      signal({
        targetId: 'C0119',
        polarity: 'refute',
        chapterCode: 'C12-CH02-INV-TRIG',
        chapterTitle: 'Inverse Trigonometric Functions',
        label: 'Principal Values',
        attemptId: 'a2',
      }),
    ]);
    expect(Object.keys(state.chapters).sort()).toEqual([
      'C12-CH02-INV-TRIG',
      'C12-CH05-CONTINUITY-DIFF',
    ]);
    expect(state.global.activePriorities.length).toBe(2);
  });

  it('keeps hot priorities within cap', () => {
    const signals: WorkingMemorySignal[] = Array.from({ length: 40 }, (_, i) =>
      signal({
        targetId: `C${1000 + i}`,
        polarity: 'refute',
        attemptId: `a${i}`,
        submissionId: `s${i}`,
        label: `Concept ${i}`,
      }),
    );
    // Apply in pairs to promote many to active
    let state = emptyWorkingMemoryState();
    for (let i = 0; i < signals.length; i++) {
      state = applyWorkingMemorySignals(state, [signals[i]]);
      state = applyWorkingMemorySignals(state, [
        { ...signals[i], attemptId: `a${i}-b`, submissionId: `s${i}-b` },
      ]);
    }
    const hot =
      state.global.activePriorities.length + state.global.recentStrengths.length;
    expect(hot).toBeLessThanOrEqual(WORKING_MEMORY_MAX_ACTIVE_ITEMS);
  });

  it('templates misconception and strength claims', () => {
    const state = applyWorkingMemorySignals(null, [
      signal({
        targetId: 'M1036',
        targetType: 'misconception',
        polarity: 'refute',
        label: 'Did not simplify',
        attemptId: 'am1',
      }),
      signal({
        targetId: 'ST0024',
        targetType: 'strength',
        polarity: 'support',
        label: 'Correct function recognition',
        attemptId: 'as1',
      }),
    ]);
    expect(state.chapters['C12-CH05-CONTINUITY-DIFF'].activeMisconceptions[0].claim).toBe(
      'Active misconception: Did not simplify.',
    );
    expect(state.chapters['C12-CH05-CONTINUITY-DIFF'].strengths[0].claim).toBe(
      'Strength: Correct function recognition.',
    );
  });
});
