import * as path from 'node:path';

const DEFAULT_LOCAL_DIR = './uploads';

export function resolveLocalStorageRoots(localDir?: string): string[] {
  const configuredDir = localDir?.trim() || DEFAULT_LOCAL_DIR;

  if (path.isAbsolute(configuredDir)) {
    return [path.normalize(configuredDir)];
  }

  const cwdRoot = path.resolve(process.cwd(), configuredDir);
  const parentRoot = path.resolve(process.cwd(), '..', configuredDir);

  return cwdRoot === parentRoot
    ? [cwdRoot]
    : [cwdRoot, parentRoot];
}

export function resolvePrimaryLocalStorageRoot(localDir?: string): string {
  return resolveLocalStorageRoots(localDir)[0];
}
