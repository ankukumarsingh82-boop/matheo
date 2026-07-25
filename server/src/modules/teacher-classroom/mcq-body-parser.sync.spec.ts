import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The MCQ parser is deliberately duplicated: the server derives what gets
 * stored, the app re-derives what gets displayed. When the copies drift, a
 * question stored under one interpretation is rendered under another — which is
 * how stray-brace options and half-peeled stems reached the teacher UI.
 *
 * Keep both files byte-identical. The file intentionally has no relative
 * imports so a plain copy is always valid in either tree.
 */
describe('mcq-body-parser app/server sync', () => {
  const serverPath = join(__dirname, 'mcq-body-parser.ts');
  const appPath = join(
    __dirname,
    '..',
    '..',
    '..',
    '..',
    'app',
    'src',
    'lib',
    'worksheet',
    'mcq-body-parser.ts',
  );

  it('server and app copies are byte-identical', () => {
    const serverSource = readFileSync(serverPath, 'utf8');
    const appSource = readFileSync(appPath, 'utf8');

    if (serverSource !== appSource) {
      throw new Error(
        'mcq-body-parser.ts has drifted between server and app.\n' +
          'Copy the intended version over the other so both trees parse MCQs identically:\n' +
          '  cp app/src/lib/worksheet/mcq-body-parser.ts server/src/modules/teacher-classroom/mcq-body-parser.ts\n' +
          `(server ${serverSource.length} bytes vs app ${appSource.length} bytes)`,
      );
    }

    expect(serverSource).toEqual(appSource);
  });

  it('has no relative imports that would break the copy', () => {
    const serverSource = readFileSync(serverPath, 'utf8');
    expect(serverSource).not.toMatch(/^\s*import\s.*from\s+['"]\./m);
  });
});
