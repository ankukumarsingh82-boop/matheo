import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isTableMarkupLine,
  normalizeTableSource,
  rewritePictographIcons,
  splitDisplaySegments,
} from './display-tables.ts';
import { CORRECT_PRINT_INSTRUCTION, CORRECT_PRINT_TOKEN } from './worksheet/correct-print.ts';

const Q5_MASHED =
  'The number of students absent in four classes is given below: Class VI-A VI-B VI-C VI-D ClassVI−AVI−BVI−CVI−D Absent 3 7 5 2 Which class had the maximum number of absentees?';

function onlyTable(text: string) {
  const segs = splitDisplaySegments(text);
  const tables = segs.filter((s) => s.type === 'table');
  assert.equal(tables.length, 1, JSON.stringify(segs, null, 2));
  return tables[0].type === 'table' ? tables[0].table : null;
}

describe('normalizeTableSource', () => {
  it('expands glued class headers and drops the duplicate spaced copy', () => {
    const out = normalizeTableSource('Class VI-A VI-B VI-C VI-D ClassVI−AVI−BVI−CVI−D');
    assert.equal(out, 'Class VI-A VI-B VI-C VI-D');
  });

  it('folds mathematical italic letters via NFKC', () => {
    assert.equal('𝐶𝑙𝑎𝑠𝑠'.normalize('NFKC'), 'Class');
    assert.match(normalizeTableSource('𝐶𝑙𝑎𝑠𝑠 VI-A'), /Class/);
  });
});

describe('splitDisplaySegments — Q5 class-absent table', () => {
  it('recovers the mashed extract that KaTeX currently italicizes', () => {
    const segs = splitDisplaySegments(Q5_MASHED);
    const table = segs.find((s) => s.type === 'table');
    assert.ok(table && table.type === 'table', JSON.stringify(segs, null, 2));
    assert.deepEqual(table.table.rows, [
      ['Class', 'VI-A', 'VI-B', 'VI-C', 'VI-D'],
      ['Absent', '3', '7', '5', '2'],
    ]);
    const prose = segs
      .filter((s) => s.type === 'text')
      .map((s) => (s.type === 'text' ? s.value : ''))
      .join(' ');
    assert.match(prose, /given below/);
    assert.match(prose, /maximum number/);
  });

  it('parses two whitespace-separated rows', () => {
    const table = onlyTable('Class VI-A VI-B VI-C VI-D\nAbsent 3 7 5 2');
    assert.deepEqual(table?.rows[0], ['Class', 'VI-A', 'VI-B', 'VI-C', 'VI-D']);
    assert.deepEqual(table?.rows[1], ['Absent', '3', '7', '5', '2']);
  });

  it('compacts spaced class-section hyphens', () => {
    const table = onlyTable('Class VI - A VI - B VI - C VI - D\nAbsent 3 7 5 2');
    assert.deepEqual(table?.rows[0], ['Class', 'VI-A', 'VI-B', 'VI-C', 'VI-D']);
  });

  it('parses a markdown pipe table', () => {
    const table = onlyTable(
      ['| Class | VI-A | VI-B | VI-C | VI-D |', '| Absent | 3 | 7 | 5 | 2 |'].join('\n'),
    );
    assert.deepEqual(table?.rows[0], ['Class', 'VI-A', 'VI-B', 'VI-C', 'VI-D']);
    assert.deepEqual(table?.rows[1], ['Absent', '3', '7', '5', '2']);
  });

  it('parses a GFM table with a separator row', () => {
    const table = onlyTable(
      [
        '| Class | VI-A | VI-B | VI-C | VI-D |',
        '| --- | --- | --- | --- | --- |',
        '| Absent | 3 | 7 | 5 | 2 |',
      ].join('\n'),
    );
    assert.equal(table?.rows.length, 2);
    assert.deepEqual(table?.rows[1], ['Absent', '3', '7', '5', '2']);
  });
});

describe('splitDisplaySegments — LaTeX tabular', () => {
  it('parses a bordered NCERT-style tabular', () => {
    const src = String.raw`\begin{tabular}{|c|c|c|c|c|}
\hline
Class & VI-A & VI-B & VI-C & VI-D \\
\hline
Absent & 3 & 7 & 5 & 2 \\
\hline
\end{tabular}`;
    const table = onlyTable(src);
    assert.deepEqual(table?.rows, [
      ['Class', 'VI-A', 'VI-B', 'VI-C', 'VI-D'],
      ['Absent', '3', '7', '5', '2'],
    ]);
  });

  it('keeps math delimiters inside cells', () => {
    const src = String.raw`We do this in the following table.

\begin{tabular}{|l|c|c|}
\hline Sum & 2 & 3 \\
\hline Probability & \(\frac{1}{36}\) & \(\frac{2}{36}\) \\
\hline
\end{tabular}

Observe that the chance is highest.`;
    const segs = splitDisplaySegments(src);
    assert.equal(segs.filter((s) => s.type === 'table').length, 1);
    const table = segs.find((s) => s.type === 'table');
    assert.ok(table && table.type === 'table');
    assert.equal(table.table.rows[1][1], String.raw`\(\frac{1}{36}\)`);
    assert.match(segs[0].type === 'text' ? segs[0].value : '', /following table/);
    assert.match(segs[2].type === 'text' ? segs[2].value : '', /Observe/);
  });
});

describe('splitDisplaySegments — LaTeX array', () => {
  const DIGIT_ARRAY = String.raw`\begin{array}{|c|c|c|c|c|c|c|c|c|c|c|}
\hline
\text{Digit} & 0 & 1 & 2 & 3 & 4 & 5 & 6 & 7 & 8 & 9 \\
\hline
\text{Frequency} & 22 & 26 & 22 & 22 & 20 & 10 & 14 & 28 & 16 & 20 \\
\hline
\end{array}`;

  it('parses a bordered array the same as tabular', () => {
    const table = onlyTable(DIGIT_ARRAY);
    assert.deepEqual(table?.rows[0], ['Digit', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    assert.deepEqual(table?.rows[1], [
      'Frequency',
      '22',
      '26',
      '22',
      '22',
      '20',
      '10',
      '14',
      '28',
      '16',
      '20',
    ]);
  });

  it('unwraps \\[ \\] around an array and keeps surrounding prose', () => {
    const src = [
      'The frequency distribution of their unit place digit is given in Table 15.7:',
      '\\[',
      DIGIT_ARRAY,
      '\\]',
      'What is the probability that the digit in its unit place is an odd number?',
    ].join('\n');
    const segs = splitDisplaySegments(src);
    const tables = segs.filter((s) => s.type === 'table');
    assert.equal(tables.length, 1, JSON.stringify(segs, null, 2));
    const prose = segs
      .filter((s) => s.type === 'text')
      .map((s) => (s.type === 'text' ? s.value : ''))
      .join('\n');
    assert.match(prose, /Table 15\.7/);
    assert.match(prose, /odd number/);
    assert.ok(!/\\begin\{array\}/.test(prose), prose);
    assert.ok(!/\\end\{array\}/.test(prose), prose);
    assert.doesNotMatch(prose.trim(), /^\\\[|\\\]$/m);
  });

  it('parses an array on the same line as display-math delimiters', () => {
    const src = String.raw`\[\begin{array}{|c|c|}
\hline
A & 1 \\
\hline
B & 2 \\
\hline
\end{array}\]`;
    const table = onlyTable(src);
    assert.deepEqual(table?.rows, [
      ['A', '1'],
      ['B', '2'],
    ]);
  });
});

describe('splitDisplaySegments — generic grids', () => {
  it('unwraps [TABLE] markdown', () => {
    const table = onlyTable(
      [
        '[TABLE]',
        '| Class interval | Frequency |',
        '| --- | --- |',
        '| 0-10 | 4 |',
        '| 10-20 | 7 |',
        '[/TABLE]',
      ].join('\n'),
    );
    assert.deepEqual(table?.rows[0], ['Class interval', 'Frequency']);
    assert.deepEqual(table?.rows[2], ['10-20', '7']);
  });

  it('keeps tally marks in one cell when pipes are escaped', () => {
    const table = onlyTable(
      [
        '| Sweet | Tally Marks | Number |',
        '| --- | --- | --- |',
        String.raw`| Jalebi | \|\|\|\|/ | 6 |`,
        '| Barfi | ||| | ______ |',
      ].join('\n'),
    );
    assert.equal(table?.rows[1][1], '||||/');
    assert.equal(table?.rows[2][1], '|||');
    assert.equal(table?.rows[2][2], '______');
  });

  it('renders pictograph category rows as a two-column table with dots', () => {
    const table = onlyTable(
      [
        'Activity / Number of symbols',
        'Drawing — G G',
        'Singing — G G G',
        'Dancing — G G G G',
        'Reading — G',
      ].join('\n'),
    );
    assert.deepEqual(table?.rows[0], ['Activity', 'Number of symbols']);
    assert.deepEqual(table?.rows[1], ['Drawing', '●●']);
    assert.deepEqual(table?.rows[4], ['Reading', '●']);
  });
});

describe('splitDisplaySegments — non-tables', () => {
  it('does not treat a math interval as a table', () => {
    const segs = splitDisplaySegments(String.raw`x \in [5, \infty)`);
    assert.equal(segs.length, 1);
    assert.equal(segs[0].type, 'text');
  });

  it('does not treat absolute value as a table', () => {
    const segs = splitDisplaySegments(String.raw`|x| \ge 3`);
    assert.equal(segs[0].type, 'text');
  });

  it('does not treat two 3-word prose lines as a table', () => {
    const segs = splitDisplaySegments('Find the value\nof each of');
    assert.ok(segs.every((s) => s.type === 'text'), JSON.stringify(segs));
  });
});

describe('Correct Print payload', () => {
  it('sends a token shorter than Nest MaxLength(500)', () => {
    assert.equal(CORRECT_PRINT_INSTRUCTION, CORRECT_PRINT_TOKEN);
    assert.ok(CORRECT_PRINT_TOKEN.length < 500);
    assert.equal(CORRECT_PRINT_TOKEN, 'correct-print');
  });
});

describe('splitDisplaySegments — live Q3 / Q7 / Q9 stems', () => {
  it('rewrites Q3 star icon runs to dots and does not make a table', () => {
    const src = [
      String.raw`Q3. In a pictograph, one \(\star\) stands for 5 books.`,
      String.raw`A student has: \(\star\ \star\ \star\ \star\)`,
      'How many books does this show?',
      String.raw`A.\ 4`,
    ].join('\n');
    const rewritten = rewritePictographIcons(src);
    assert.match(rewritten, /one ● stands/);
    assert.match(rewritten, /A student has: ●●●●/);
    assert.ok(!/\\star/.test(rewritten), rewritten);

    const segs = splitDisplaySegments(src);
    assert.ok(segs.every((s) => s.type === 'text'), JSON.stringify(segs, null, 2));
    const prose = segs.map((s) => (s.type === 'text' ? s.value : '')).join('\n');
    assert.match(prose, /●●●●/);
    assert.ok(!/\\star/.test(prose), prose);
  });

  it('renders Q7 bullet pictograph as a two-column table', () => {
    const src = [
      String.raw`Q7. A pictograph uses the key: \(\bullet = 4\) students`,
      'Activity Number of symbols',
      String.raw`Drawing \(\bullet\ \bullet\)`,
      String.raw`Singing \(\bullet\ \bullet\ \bullet\)`,
      String.raw`Dancing \(\bullet\ \bullet\ \bullet\ \bullet\)`,
      String.raw`Reading \(\bullet\)`,
    ].join('\n');
    const table = onlyTable(src);
    assert.deepEqual(table?.rows[0], ['Activity', 'Number of symbols']);
    assert.deepEqual(table?.rows[1], ['Drawing', '●●']);
    assert.deepEqual(table?.rows[2], ['Singing', '●●●']);
    assert.deepEqual(table?.rows[3], ['Dancing', '●●●●']);
    assert.deepEqual(table?.rows[4], ['Reading', '●']);
    const prose = splitDisplaySegments(src)
      .filter((s) => s.type === 'text')
      .map((s) => (s.type === 'text' ? s.value : ''))
      .join('\n');
    assert.match(prose, /\\bullet = 4/);
  });

  it('parses the live Q9 space-separated tally chart as a 3-column table', () => {
    const src = [
      'Q9. Complete the frequency table:',
      '(Note: ||||/ means a group of 5)',
      'Sweet Tally Marks Number of Students',
      'Jalebi ||||/ | 6',
      'Gulab Jamun ||||/ ||||/ 9',
      'Gujiya ||||/ ||||/ ||| ______',
      'Barfi ||| ______',
    ].join('\n');
    const segs = splitDisplaySegments(src);
    const tables = segs.filter((s) => s.type === 'table');
    assert.equal(tables.length, 1, JSON.stringify(segs, null, 2));
    const table = tables[0]?.type === 'table' ? tables[0].table : null;
    assert.deepEqual(table?.rows[0], ['Sweet', 'Tally Marks', 'Number of Students']);
    assert.deepEqual(table?.rows[1], ['Jalebi', '||||/', '6']);
    assert.deepEqual(table?.rows[2], ['Gulab Jamun', '||||/ ||||/', '9']);
    assert.deepEqual(table?.rows[3], ['Gujiya', '||||/ ||||/ |||', '______']);
    assert.deepEqual(table?.rows[4], ['Barfi', '|||', '______']);
    const prose = segs
      .filter((s) => s.type === 'text')
      .map((s) => (s.type === 'text' ? s.value : ''))
      .join('\n');
    assert.match(prose, /Note: \|{4}\/ means a group of 5/);
  });
});

describe('isTableMarkupLine', () => {
  it('recognizes class-header and absent rows so they are not math-wrapped', () => {
    assert.equal(isTableMarkupLine('Class VI-A VI-B VI-C VI-D'), true);
    assert.equal(isTableMarkupLine('Absent 3 7 5 2'), true);
    assert.equal(isTableMarkupLine(String.raw`x \in [5, \infty)`), false);
    assert.equal(isTableMarkupLine('Jalebi ||||/ | 6'), true);
    assert.equal(isTableMarkupLine(String.raw`\begin{array}{|c|c|}`), true);
    assert.equal(isTableMarkupLine(String.raw`\end{array}`), true);
  });
});
