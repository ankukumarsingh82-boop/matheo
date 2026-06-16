import * as fs from 'node:fs';
import * as path from 'node:path';
import { ConceptStepKind } from '@prisma/client';

export type Class12OcrNoteEntry = {
  chapterCode: string;
  chapterNumber: number;
  chapterTitle: string;
  sourcePdf: string;
  sourcePages: number[];
  syllabus: string;
  notes: string;
};

export type OcrConceptStepRecord = {
  kind: ConceptStepKind;
  titleKo: string;
  titleEn: string;
  titleHi?: string;
  bodyKo: string;
  bodyEn: string;
  bodyHi?: string;
  visualType?: string;
  visualUrl?: string;
  visualData?: any;
  misconception?: any;
  workedSteps?: any;
  retrievalCheck?: any;
  reflectPrompts?: any;
};

// Normalize known OCR artifacts from the generated notes JSON. The upstream
// extractor (scripts/class12-mastery/extract_class12_ocr.py) sometimes emits
// `*{` instead of `_{` for subscripts and `]*1`-style closing-bracket-star-digit
// for subscripted vectors. Until the extractor is fixed, repair at load time.
export function normalizeOcrLatex(raw: string): string {
  return raw
    .replace(/([A-Za-z0-9\])}])\*\{/g, '$1_{')
    .replace(/([\])}])\*(\d)/g, '$1_$2');
}

function loadClass12OcrNotes(): Record<string, Class12OcrNoteEntry> {
  const candidates = [
    path.resolve(__dirname, 'class12-ocr-notes.generated.json'),
    path.resolve(process.cwd(), 'dist/common/curriculum/concept-content/class12-ocr-notes.generated.json'),
    path.resolve(process.cwd(), 'src/common/curriculum/concept-content/class12-ocr-notes.generated.json'),
  ];

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    return JSON.parse(fs.readFileSync(candidate, 'utf8')) as Record<string, Class12OcrNoteEntry>;
  }
  return {};
}

export const CLASS12_OCR_NOTES = loadClass12OcrNotes();

export function getClass12OcrNote(chapterCode: string): Class12OcrNoteEntry | null {
  return CLASS12_OCR_NOTES[chapterCode] ?? null;
}

function splitIntoChunks(text: string, maxLen = 1400): string[] {
  const paras = text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (paras.length === 0) return [];

  const chunks: string[] = [];
  let current = '';

  for (const para of paras) {
    if (!current) {
      current = para;
      continue;
    }
    const candidate = `${current}\n\n${para}`;
    if (candidate.length <= maxLen) {
      current = candidate;
      continue;
    }
    chunks.push(current);
    current = para;
  }

  if (current) chunks.push(current);
  return chunks;
}

export function class12OcrBigIdea(chapterCode: string, fallback: string): string {
  const note = getClass12OcrNote(chapterCode);
  const trimmed = note?.syllabus?.trim();
  return trimmed ? normalizeOcrLatex(trimmed) : fallback;
}

export function buildClass12OcrSteps(note: Class12OcrNoteEntry): OcrConceptStepRecord[] {
  const syllabus = normalizeOcrLatex(note.syllabus);
  const steps: OcrConceptStepRecord[] = [
    {
      kind: 'HOOK',
      titleKo: 'Overview',
      titleEn: 'Overview',
      titleHi: 'Overview',
      bodyKo: `${syllabus}\n\nSource: ${note.sourcePdf} · pages ${note.sourcePages.join(', ')}`,
      bodyEn: `${syllabus}\n\nSource: ${note.sourcePdf} · pages ${note.sourcePages.join(', ')}`,
      bodyHi: `${syllabus}\n\nSource: ${note.sourcePdf} · pages ${note.sourcePages.join(', ')}`,
    },
  ];

  const chunks = splitIntoChunks(normalizeOcrLatex(note.notes));
  if (chunks.length === 0) {
    return steps;
  }

  for (let i = 0; i < chunks.length; i++) {
    const title = i === 0 ? 'Notes' : `Notes ${i + 1}`;
    steps.push({
      kind: 'ABSTRACT',
      titleKo: title,
      titleEn: title,
      titleHi: title,
      bodyKo: chunks[i],
      bodyEn: chunks[i],
      bodyHi: chunks[i],
    });
  }

  return steps;
}
