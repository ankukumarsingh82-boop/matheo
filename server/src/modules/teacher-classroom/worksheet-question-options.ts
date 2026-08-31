import {
  applyAssertionReasonOptions,
  extractMcqOptionsByLabelBoundaries,
  isInternalChoiceBody,
  latexFragmentLooksDamaged,
  mcqBoundaryOptionsAreReliable,
  mcqOptionsLookTruncated,
  parseMcqBody,
  sanitizeMcqFragment,
  sanitizeMcqStem,
  storedMcqOptionsAreUsable,
  stripMcqOptionsFromPrompt as stripMcqOptionsFromPromptShared,
} from './mcq-body-parser';
import { gateQuestionLatex } from './latex-render-gate';
import { parseCaseStudySubQuestions } from './case-study-parts.util';

export type WorksheetQuestionOption = { key: string; text: string };

function optionTextFromRow(row: Record<string, unknown>): string {
  const optionField = row.option;
  const optionIsLetter =
    typeof optionField === 'string' && /^[A-D]$/i.test(optionField.trim());

  const candidates = [
    row.text,
    row.option_text,
    row.optionText,
    row.content,
    row.description,
    row.label,
    row.value,
    row.body,
    !optionIsLetter ? optionField : undefined,
  ];

  for (const candidate of candidates) {
    if (candidate == null) continue;
    const text = String(candidate).trim();
    if (text) return text;
  }

  return '';
}

function optionKeyFromRow(row: Record<string, unknown>, index: number): string {
  const key = row.key ?? row.option_key ?? row.optionKey;
  if (typeof key === 'string' && key.trim()) return key.trim().toUpperCase();

  const optionField = row.option;
  if (typeof optionField === 'string' && /^[A-D]$/i.test(optionField.trim())) {
    return optionField.trim().toUpperCase();
  }

  return String.fromCharCode(65 + index);
}

function letterFromObjectKey(key: string): string | null {
  const optionMatch = key.match(/^option[_\s-]?([a-d])$/i)?.[1];
  if (optionMatch) return optionMatch.toUpperCase();
  if (/^[a-d]$/i.test(key)) return key.toUpperCase();
  if (/^[0-3]$/.test(key)) return String.fromCharCode(65 + Number(key));
  return null;
}

function parseOptionsFromMultilineString(value: string): WorksheetQuestionOption[] | undefined {
  const lines = value
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return undefined;

  const options = lines
    .map((line, index) => {
      const match = line.match(/^[([]?([A-D])[)\].]?\s*(.+)$/i);
      if (match) return { key: match[1].toUpperCase(), text: match[2].trim() };
      return { key: String.fromCharCode(65 + index), text: line };
    })
    .filter((row) => row.text);

  return options.length >= 2 ? options.slice(0, 4) : undefined;
}

function parseOptionsValue(options: unknown): WorksheetQuestionOption[] | undefined {
  if (!options) return undefined;

  if (typeof options === 'string') {
    const trimmed = options.trim();
    if (!trimmed) return undefined;
    try {
      return parseOptionsValue(JSON.parse(trimmed));
    } catch {
      return parseOptionsFromMultilineString(trimmed);
    }
  }

  if (Array.isArray(options)) {
    const parsed = options
      .map((entry, index) => {
        if (typeof entry === 'string') {
          const match = entry.match(/^[([]?([A-D])[)\].]?\s*(.+)$/i);
          if (match) return { key: match[1].toUpperCase(), text: match[2].trim() };
          return { key: String.fromCharCode(65 + index), text: entry.trim() };
        }
        if (Array.isArray(entry) && entry.length >= 2) {
          return { key: String(entry[0]).toUpperCase(), text: String(entry[1]).trim() };
        }
        if (entry && typeof entry === 'object') {
          const row = entry as Record<string, unknown>;
          const text = optionTextFromRow(row);
          if (!text) return null;
          return {
            key: optionKeyFromRow(row, index),
            text,
          };
        }
        return null;
      })
      .filter((row): row is WorksheetQuestionOption => Boolean(row?.text));

    return parsed.length ? parsed : undefined;
  }

  if (typeof options === 'object' && options !== null) {
    const obj = options as Record<string, unknown>;
    if (Array.isArray(obj.choices)) return parseOptionsValue(obj.choices);
    if (Array.isArray(obj.options)) return parseOptionsValue(obj.options);
    if (Array.isArray(obj.items)) return parseOptionsValue(obj.items);

    const entries = Object.entries(obj).flatMap(([key, value]) => {
      if (typeof value === 'string') {
        const letter = letterFromObjectKey(key);
        return [[(letter ?? key).toUpperCase(), value] as const];
      }
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const nested = value as Record<string, unknown>;
        const text = optionTextFromRow(nested);
        if (!text) return [];
        const letter = letterFromObjectKey(key);
        return [[(letter ?? key).toUpperCase(), text] as const];
      }
      return [];
    });

    if (entries.length >= 2) {
      return entries.map(([key, text]) => ({ key, text: String(text) }));
    }
  }

  return undefined;
}

export function isMcqQuestionType(questionType?: string | null, kind?: string | null): boolean {
  const raw = String(questionType ?? kind ?? '').toLowerCase();
  return raw === 'mcq';
}

export function extractMcqOptionsFromBody(body: string): WorksheetQuestionOption[] {
  if (isInternalChoiceBody(body)) return [];

  const assertionReason = applyAssertionReasonOptions(body);
  if (assertionReason) return assertionReason.options;

  const parsed = parseMcqBody(body);
  if ((parsed?.options.length ?? 0) >= 2 && !mcqOptionsLookTruncated(parsed!.options)) {
    return parsed!.options;
  }

  const boundary = extractMcqOptionsByLabelBoundaries(body);
  return mcqBoundaryOptionsAreReliable(boundary, body) ? boundary : [];
}

function stripMcqOptionsFromPrompt(prompt: string, options: WorksheetQuestionOption[]): string {
  return stripMcqOptionsFromPromptShared(prompt, options);
}

function optionsLookDelimiterDamaged(options: WorksheetQuestionOption[]): boolean {
  return options.some((option) => {
    const text = option.text.trim();
    if (/^\\[\s(]/.test(text) || /\\[()]/.test(text)) return true;
    // Leading `}` / unbalanced braces make KaTeX reject the whole option.
    return latexFragmentLooksDamaged(text);
  });
}

export function parseWorksheetQuestionOptions(
  options: unknown,
  prompt?: string | null,
  questionType?: string | null,
  kind?: string | null,
): WorksheetQuestionOption[] | undefined {
  const parsed = parseOptionsValue(options);
  if (parsed?.length) {
    if (!mcqOptionsLookTruncated(parsed) && !optionsLookDelimiterDamaged(parsed)) {
      return parsed.map((option) => ({
        key: option.key,
        text: sanitizeMcqFragment(option.text),
      }));
    }
    if (prompt?.trim()) {
      const fromBody = extractMcqOptionsFromBody(prompt);
      if (fromBody.length >= 2 && !mcqOptionsLookTruncated(fromBody)) {
        return fromBody.map((option) => ({
          key: option.key,
          text: sanitizeMcqFragment(option.text),
        }));
      }
    }
    return parsed.map((option) => ({
      key: option.key,
      text: sanitizeMcqFragment(option.text),
    }));
  }

  if (prompt?.trim()) {
    const fromBody = extractMcqOptionsFromBody(prompt);
    if (fromBody.length >= 2) {
      return fromBody.map((option) => ({
        key: option.key,
        text: sanitizeMcqFragment(option.text),
      }));
    }
  }

  const isMcq = isMcqQuestionType(questionType, kind);
  if (!isMcq || !prompt?.trim()) return undefined;

  return undefined;
}

function isLongFormQuestionType(questionType?: string | null, kind?: string | null): boolean {
  const raw = String(questionType ?? kind ?? '').toLowerCase();
  return raw === 'long_answer' || raw === 'long' || raw === 'case_study';
}

export function normalizeQuestionOptionsForStorage(
  options: unknown,
  prompt: string,
  questionType?: string | null,
  kind?: string | null,
): { prompt: string; options: { choices: WorksheetQuestionOption[] } | null } {
  if (isInternalChoiceBody(prompt)) {
    return { prompt, options: null };
  }

  const incoming = parseOptionsValue(options);
  const incomingUsable = storedMcqOptionsAreUsable(incoming);

  const persistChoices = (
    body: string,
    choices: WorksheetQuestionOption[],
  ): { prompt: string; options: { choices: WorksheetQuestionOption[] } | null } => {
    const sanitized = choices.map((option) => ({
      key: option.key,
      text: sanitizeMcqFragment(option.text),
    }));
    const gated = gateQuestionLatex(
      sanitizeMcqStem(stripMcqOptionsFromPrompt(body, sanitized)),
      sanitized,
    );
    return {
      prompt: gated.body,
      options: { choices: gated.options?.length ? gated.options : sanitized },
    };
  };

  const assertionReason = applyAssertionReasonOptions(prompt);
  if (assertionReason) {
    const stem = assertionReason.stem.trim() || prompt;
    if (incomingUsable && incoming?.length) {
      return persistChoices(stem, incoming);
    }
    return {
      prompt: stem,
      options: {
        choices: assertionReason.options.map((option) => ({
          key: option.key,
          text: option.text,
        })),
      },
    };
  }

  if (incomingUsable && incoming?.length) {
    return persistChoices(prompt, incoming);
  }

  if (isLongFormQuestionType(questionType, kind)) {
    return { prompt, options: null };
  }

  const parsedFromBody = parseMcqBody(prompt);
  const strongParsed =
    (parsedFromBody?.options?.length ?? 0) >= 2 &&
    !mcqOptionsLookTruncated(parsedFromBody!.options)
      ? parsedFromBody!.options
      : [];
  const boundaryOptions = extractMcqOptionsByLabelBoundaries(prompt);
  const reliableBoundary = mcqBoundaryOptionsAreReliable(boundaryOptions, prompt)
    ? boundaryOptions
    : [];
  const bodyOptions = strongParsed.length ? strongParsed : reliableBoundary;
  const declaredMcq = isMcqQuestionType(questionType, kind);
  const isMcq = declaredMcq || bodyOptions.length >= 2;
  const parsed = parseWorksheetQuestionOptions(
    options,
    prompt,
    isMcq ? 'mcq' : questionType,
    kind,
  ) ?? (bodyOptions.length ? bodyOptions : undefined);

  if (!parsed?.length || !isMcq) {
    return { prompt, options: null };
  }

  // When MCQ was inferred only from body text, require strong parse or reliable boundary.
  if (!declaredMcq && !strongParsed.length && !mcqBoundaryOptionsAreReliable(parsed, prompt)) {
    return { prompt, options: null };
  }

  return persistChoices(prompt, parsed);
}

function resolveSectionLabels(worksheetMetadata?: unknown) {
  const metadata = (worksheetMetadata ?? {}) as Record<string, unknown>;
  const sections = Array.isArray(metadata.sections)
    ? (metadata.sections as Array<{ id?: string; label?: string; questionType?: string }>)
    : [];
  const sectionLabels = new Map(
    sections
      .filter((section) => section.id && section.label)
      .map((section) => [String(section.id), String(section.label)]),
  );
  const sectionTypes = new Map(
    sections
      .filter((section) => section.id && section.questionType)
      .map((section) => [String(section.id), String(section.questionType)]),
  );
  return { sectionLabels, sectionTypes };
}

export type WorksheetOrBranch = { label: string; text: string; subParts?: string[] };

export function parseOrBranches(value: unknown): WorksheetOrBranch[] | undefined {
  if (!Array.isArray(value) || value.length !== 2) return undefined;
  const branches = value.map((item, index) => {
    if (!item || typeof item !== 'object') return null;
    const row = item as Record<string, unknown>;
    const text = typeof row.text === 'string' ? row.text.trim() : '';
    if (!text) return null;
    const label =
      typeof row.label === 'string' && row.label.trim()
        ? row.label.trim()
        : index === 0
          ? '(i)'
          : '(ii)';
    const subParts = Array.isArray(row.subParts)
      ? row.subParts.map((part) => String(part).trim()).filter(Boolean)
      : undefined;
    return { label, text, ...(subParts?.length ? { subParts } : {}) };
  });
  if (branches[0] && branches[1]) return [branches[0], branches[1]];
  return undefined;
}

export function mapStudentAssignmentQuestion(
  question: {
    position: number;
    kind: string;
    prompt: string;
    marks: number | null;
    sourceLabel: string | null;
    options: unknown;
    metadata: unknown;
  },
  worksheetMetadata?: unknown,
  optionsOverride?: unknown,
): {
  position: number;
  kind: string;
  prompt: string;
  marks: number | null;
  sourceLabel: string | null;
  questionType: string | null;
  sectionLabel: string | null;
  options: WorksheetQuestionOption[];
  subParts?: Array<{ body: string; questionNumber?: string; marks?: number }>;
  orBranches?: WorksheetOrBranch[];
  diagramSvg: string | null;
  /** Always null for students — captions are grading/admin only. */
  diagramText: string | null;
  diagramImageUrls: string[];
  diagrams: Array<{
    label: string | null;
    diagramText: string | null;
    diagramSvg: string | null;
    diagramImageUrl: string | null;
    diagramVerifyStatus: 'matched' | 'failed' | 'skipped';
  }>;
} {
  const meta = (question.metadata ?? {}) as Record<string, unknown>;
  const { sectionLabels, sectionTypes } = resolveSectionLabels(worksheetMetadata);
  const sectionId = meta.sectionId ? String(meta.sectionId) : null;
  const questionType =
    (meta.questionType ? String(meta.questionType) : null)
    ?? (sectionId ? sectionTypes.get(sectionId) ?? null : null);
  const sectionLabel =
    (meta.sectionLabel ? String(meta.sectionLabel) : null)
    ?? (sectionId ? sectionLabels.get(sectionId) ?? null : null);
  const rawQuestionType = questionType ?? question.kind;
  const options =
    parseWorksheetQuestionOptions(
      optionsOverride ?? question.options,
      question.prompt,
      rawQuestionType,
      question.kind,
    ) ?? [];
  const rawPrompt =
    options.length && isMcqQuestionType(questionType, question.kind)
      ? stripMcqOptionsFromPrompt(question.prompt, options)
      : question.prompt;
  const passage =
    typeof meta.passage === 'string' && meta.passage.trim()
      ? meta.passage.trim()
      : null;
  const caseStudyParts = parseCaseStudySubQuestions(meta.subQuestions);
  const prompt = stripFigTokensForDisplay(
    questionType === 'case_study' && passage ? passage : rawPrompt,
  );
  const subParts =
    questionType === 'case_study' && caseStudyParts.length
      ? caseStudyParts.map((part) => ({
          body: stripFigTokensForDisplay(part.body),
          questionNumber: part.questionNumber,
          marks: part.marks,
        }))
      : undefined;
  const diagramSvg =
    typeof meta.diagramSvg === 'string' && meta.diagramSvg.trim()
      ? meta.diagramSvg
      : null;
  type StudentDiagram = {
    label: string | null;
    diagramText: string | null;
    diagramSvg: string | null;
    diagramImageUrl: string | null;
    diagramVerifyStatus: 'matched' | 'failed' | 'skipped';
  };
  const diagrams: StudentDiagram[] = [];
  if (Array.isArray(meta.diagrams)) {
    for (const raw of meta.diagrams) {
      const diagram = (raw ?? {}) as Record<string, unknown>;
      const diagramSvgPart =
        typeof diagram.diagramSvg === 'string' && diagram.diagramSvg.trim()
          ? diagram.diagramSvg
          : null;
      const diagramImageUrl =
        typeof diagram.diagramImageUrl === 'string' && diagram.diagramImageUrl.trim()
          ? diagram.diagramImageUrl.trim()
          : null;
      if (!diagramSvgPart && !diagramImageUrl) continue;
      const status = diagram.diagramVerifyStatus;
      diagrams.push({
        label:
          typeof diagram.label === 'string' && diagram.label.trim()
            ? diagram.label.trim()
            : null,
        diagramText: null,
        diagramSvg: diagramSvgPart,
        diagramImageUrl,
        diagramVerifyStatus:
          status === 'matched' || status === 'failed' || status === 'skipped'
            ? status
            : 'skipped',
      });
    }
  }

  const diagramImageUrls = Array.isArray(meta.diagramImageUrls)
    ? meta.diagramImageUrls.map(String).map((url) => url.trim()).filter(Boolean)
    : [];
  const orBranches = parseOrBranches(meta.orBranches);

  return {
    position: question.position,
    kind: question.kind,
    prompt,
    marks: question.marks,
    sourceLabel: question.sourceLabel,
    questionType,
    sectionLabel,
    options,
    ...(subParts?.length ? { subParts } : {}),
    ...(orBranches ? { orBranches } : {}),
    diagramSvg,
    diagramText: null,
    diagramImageUrls,
    diagrams,
  };
}

/** Remove machine [FIG_n] tokens from student-facing stems. */
export function stripFigTokensForDisplay(text: string): string {
  return text
    .replace(/\[FIG_\d+\]/gi, '')
    .replace(/\[FIG\]/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function mapStudentAssignmentQuestions(
  questions: Array<{
    position: number;
    kind: string;
    prompt: string;
    marks: number | null;
    sourceLabel: string | null;
    options: unknown;
    metadata: unknown;
  }>,
  worksheetMetadata?: unknown,
) {
  return questions.map((question) => mapStudentAssignmentQuestion(question, worksheetMetadata));
}

export async function resolveStudentAssignmentQuestions(
  questions: Array<{
    position: number;
    kind: string;
    prompt: string;
    marks: number | null;
    sourceLabel: string | null;
    questionRef: string | null;
    options: unknown;
    metadata: unknown;
  }>,
  worksheetMetadata: unknown,
  fetchKbOptions?: (questionId: string) => Promise<unknown | null>,
) {
  return Promise.all(
    questions.map(async (question) => {
      let mapped = mapStudentAssignmentQuestion(question, worksheetMetadata);
      if (mapped.options.length || !fetchKbOptions || !question.questionRef) {
        return mapped;
      }
      if (!isMcqQuestionType(mapped.questionType, mapped.kind)) {
        return mapped;
      }

      try {
        const kbOptions = await fetchKbOptions(question.questionRef);
        if (!kbOptions) return mapped;
        mapped = mapStudentAssignmentQuestion(question, worksheetMetadata, kbOptions);
      } catch {
        return mapped;
      }
      return mapped;
    }),
  );
}

export function buildQuickWorksheetTitle(
  chapters: Array<{ title?: string | null; chapterNumber?: number | null }>,
): string {
  if (!chapters.length) return 'Worksheet';

  const titles = chapters
    .map((chapter) => chapter.title?.trim())
    .filter((title): title is string => Boolean(title));

  if (titles.length === 1) return titles[0];
  if (titles.length === 2) return `${titles[0]} & ${titles[1]}`;
  if (titles.length <= 3) return titles.join(' · ');

  const numbers = chapters
    .map((chapter) => chapter.chapterNumber)
    .filter((value): value is number => Number.isFinite(value));
  if (numbers.length) return `Chapters ${numbers.join(', ')}`;

  return titles.slice(0, 2).join(' · ');
}
