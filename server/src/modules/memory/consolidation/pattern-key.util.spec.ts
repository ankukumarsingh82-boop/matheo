import { ConsolidationPatternType } from '@prisma/client';
import { buildPatternKey, mergeUniqueIds } from './pattern-key.util';

describe('pattern-key.util', () => {
  it('builds stable key regardless of related id order', () => {
    const a = buildPatternKey(ConsolidationPatternType.co_occurrence, ['SIGN', 'INTERP']);
    const b = buildPatternKey(ConsolidationPatternType.co_occurrence, ['INTERP', 'SIGN']);
    expect(a).toBe(b);
    expect(a).toBe('co_occurrence:INTERP|SIGN');
  });

  it('merges unique ids', () => {
    expect(mergeUniqueIds(['a', 'b'], ['b', 'c'], undefined)).toEqual(['a', 'b', 'c']);
  });
});
