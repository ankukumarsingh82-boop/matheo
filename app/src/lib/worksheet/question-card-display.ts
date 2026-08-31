import {
  applyAssertionReasonOptions,
  latexFragmentLooksDamaged,
  mcqBoundaryOptionsAreReliable,
  mcqOptionsLookTruncated,
  parseMcqBody,
  sanitizeMcqFragment,
  sanitizeMcqStem,
  storedMcqOptionsAreUsable,
  stripLeadingQuestionNumber,
  stripMcqOptionsFromPrompt,
  extractMcqOptionsByLabelBoundaries,
} from './mcq-body-parser.ts';
import type { WorksheetQuestionOption } from './worksheet-document.ts';

export { storedMcqOptionsAreUsable };

export type QuestionCardDisplayInput = {
  body: string;
  options?: WorksheetQuestionOption[];
  originalQuestionNumber?: string;
  isEditing: boolean;
  hasEditedContent: boolean;
};

export type QuestionCardDisplay = {
  displayBody: string;
  displayOptions: WorksheetQuestionOption[] | undefined;
};

function stripNumber(body: string, originalQuestionNumber?: string): string {
  return stripLeadingQuestionNumber(sanitizeMcqStem(body), originalQuestionNumber);
}

/** Extract-time recovery: re-derive stem/options from a damaged OCR body. */
export function deriveQuestionCardDisplay(
  body: string,
  stored: WorksheetQuestionOption[] = [],
  originalQuestionNumber?: string,
): QuestionCardDisplay {
  const assertionReason = applyAssertionReasonOptions(body);
  if (assertionReason) {
    return {
      displayBody: stripLeadingQuestionNumber(
        assertionReason.stem,
        originalQuestionNumber,
      ),
      displayOptions: assertionReason.options.map((option) => ({
        key: option.key,
        text: option.text,
      })),
    };
  }

  const bodyHasQquad = /\\qquad/i.test(body);
  const storedDamaged =
    stored.length > 0 &&
    (mcqOptionsLookTruncated(stored) ||
      stored.some(
        (option) =>
          /^\\[\s(]/.test(option.text.trim()) ||
          /\\[()]/.test(option.text) ||
          latexFragmentLooksDamaged(option.text),
      ));

  const parsedFallback =
    !stored.length || bodyHasQquad || storedDamaged ? parseMcqBody(body) : null;
  const boundaryFallback =
    !parsedFallback?.options.length && (!stored.length || storedDamaged || bodyHasQquad)
      ? extractMcqOptionsByLabelBoundaries(body)
      : [];

  const preferParsed =
    (bodyHasQquad || storedDamaged) &&
    (parsedFallback?.options?.length ?? 0) >= 2 &&
    !mcqOptionsLookTruncated(parsedFallback!.options);

  let options: WorksheetQuestionOption[] | undefined;
  if (preferParsed) {
    options = parsedFallback!.options;
  } else if (stored.length && !storedDamaged && !bodyHasQquad) {
    options = stored;
  } else if (parsedFallback?.options?.length) {
    options = parsedFallback.options;
  } else if (mcqBoundaryOptionsAreReliable(boundaryFallback, body)) {
    options = boundaryFallback;
  } else if (stored.length) {
    options = stored;
  }

  const sanitizedOptions = options?.map((option) => ({
    key: option.key,
    text: sanitizeMcqFragment(option.text),
  }));

  let bodyCandidate =
    (preferParsed || storedDamaged || bodyHasQquad
      ? parsedFallback?.stem?.trim()
      : null) ||
    parsedFallback?.stem?.trim() ||
    body;

  if (sanitizedOptions && sanitizedOptions.length >= 2) {
    const stripped = stripMcqOptionsFromPrompt(body, sanitizedOptions);
    if (stripped?.trim() && !/\\qquad/i.test(stripped)) {
      bodyCandidate = stripped;
    } else if (parsedFallback?.stem?.trim()) {
      bodyCandidate = parsedFallback.stem;
    } else {
      const cut = body.search(/\\qquad/i);
      if (cut >= 0) {
        bodyCandidate = body.slice(0, cut).trim() || bodyCandidate;
      }
    }
    bodyCandidate = sanitizeMcqStem(bodyCandidate);
  }

  return {
    displayBody: stripNumber(bodyCandidate, originalQuestionNumber),
    displayOptions: sanitizedOptions,
  };
}

/**
 * Teacher-card stem + options. Trust stored/edited rows; only re-parse OCR
 * when options are missing or damaged.
 */
export function resolveQuestionCardDisplay(input: QuestionCardDisplayInput): QuestionCardDisplay {
  const stored = input.options ?? [];
  const storedUsable = storedMcqOptionsAreUsable(stored);
  const derived = deriveQuestionCardDisplay(input.body, stored, input.originalQuestionNumber);

  if (input.isEditing) {
    return {
      displayBody: input.body,
      displayOptions: storedUsable || stored.length ? stored : derived.displayOptions,
    };
  }

  if (input.hasEditedContent || storedUsable) {
    const assertionReason = applyAssertionReasonOptions(input.body);
    return {
      displayBody: stripLeadingQuestionNumber(
        assertionReason?.stem?.trim() || input.body,
        input.originalQuestionNumber,
      ),
      displayOptions: storedUsable
        ? stored
        : (assertionReason?.options ?? derived.displayOptions ?? stored),
    };
  }

  return derived;
}
