import * as path from 'node:path';
import { resolveLocalStorageRoots, resolvePrimaryLocalStorageRoot } from './local-storage-path.util';

describe('local storage path util', () => {
  it('returns both current and parent upload roots for relative directories', () => {
    const expectedCurrent = path.resolve(process.cwd(), './uploads');
    const expectedParent = path.resolve(process.cwd(), '..', './uploads');

    expect(resolveLocalStorageRoots('./uploads')).toEqual([expectedCurrent, expectedParent]);
    expect(resolvePrimaryLocalStorageRoot('./uploads')).toBe(expectedCurrent);
  });

  it('returns a single normalized root for absolute directories', () => {
    const absoluteDir = path.resolve('/tmp', 'mathema-uploads');

    expect(resolveLocalStorageRoots(absoluteDir)).toEqual([absoluteDir]);
    expect(resolvePrimaryLocalStorageRoot(absoluteDir)).toBe(absoluteDir);
  });
});
