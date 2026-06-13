const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');
const manifestPath = path.join(__dirname, 'chapter-pdf-manifest.json');
const excerptsPath = path.join(repoRoot, 'server', 'src', 'common', 'curriculum', 'concept-content', 'ncert-excerpts.json');
const grade11ProblemsPath = path.join(__dirname, 'output', 'from_mmd', 'grade-11.problems.json');
const grade12ProblemsPath = path.join(__dirname, 'output', 'from_mmd', 'grade-12.problems.json');

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function countByChapter(problemPayload) {
  const counts = new Map();
  for (const problem of problemPayload.problems || []) {
    const key = Number(problem.chapterNumber);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

function formatRow(cells, widths) {
  return cells.map((cell, index) => String(cell).padEnd(widths[index])).join('  ');
}

function main() {
  const manifest = readJson(manifestPath);
  const excerpts = readJson(excerptsPath);
  const grade11Counts = countByChapter(readJson(grade11ProblemsPath));
  const grade12Counts = countByChapter(readJson(grade12ProblemsPath));

  const rows = manifest.entries.map((entry) => {
    const absolutePdf = path.join(repoRoot, entry.filename);
    const pdfExists = fs.existsSync(absolutePdf);
    const pdfSizeKb = pdfExists ? Math.round(fs.statSync(absolutePdf).size / 1024) : 0;
    const excerptExists = Boolean(excerpts[entry.chapterCode]);
    const problemCount =
      entry.ncertClass === 'CLASS_11'
        ? grade11Counts.get(entry.chapterNumber) || 0
        : grade12Counts.get(entry.chapterNumber) || 0;

    return {
      filename: entry.filename,
      chapterCode: entry.chapterCode,
      chapter: `${entry.ncertClass.replace('CLASS_', 'Class ')} Ch ${entry.chapterNumber}`,
      pdfExists: pdfExists ? 'yes' : 'no',
      sizeKb: pdfExists ? `${pdfSizeKb} KB` : '—',
      excerpt: excerptExists ? 'yes' : 'no',
      problems: String(problemCount),
      status: pdfExists && excerptExists && problemCount > 0 ? 'covered' : 'needs work',
    };
  });

  const widths = [32, 30, 14, 8, 10, 8, 8, 10];
  console.log(formatRow(
    ['PDF', 'Chapter Code', 'Chapter', 'PDF?', 'Size', 'Excerpt', 'Problems', 'Status'],
    widths,
  ));
  console.log(formatRow(widths.map((w) => '-'.repeat(w)), widths));
  for (const row of rows) {
    console.log(formatRow(
      [row.filename, row.chapterCode, row.chapter, row.pdfExists, row.sizeKb, row.excerpt, row.problems, row.status],
      widths,
    ));
  }

  const covered = rows.filter((row) => row.status === 'covered').length;
  console.log('');
  console.log(`Covered: ${covered}/${rows.length}`);
  console.log('Interpretation: "covered" means the local PDF already maps to an existing ConceptLesson, has a stored NCERT excerpt, and has extracted practice problems in scripts/ncert-pdf-extract/output/from_mmd.');
}

main();
