import {
  applyAssertionReasonOptions,
  extractMcqOptionsByLabelBoundaries,
  mcqBoundaryOptionsAreReliable,
  mcqOptionsLookTruncated,
  parseMcqBody,
  sanitizeMcqStem,
  storedMcqOptionsAreUsable,
  stripMcqOptionsFromPrompt,
} from './mcq-body-parser.ts';

export type LoadedMcqOption = { key: string; text: string };

export type LoadedMcqContent = {
  body: string;
  options?: LoadedMcqOption[];
  questionType: string;
};

/**
 * Reload path for a persisted question. Trust stored options when they are
 * complete; only re-parse the stem as OCR when they are missing or damaged.
 */
export function resolveLoadedMcqContent(input: {
  body: string;
  storedOptions?: LoadedMcqOption[];
  questionType: string;
}): LoadedMcqContent {
  const stored = input.storedOptions ?? [];
  const storedUsable = storedMcqOptionsAreUsable(stored);
  const skipMcqReparse =
    input.questionType === 'long_answer' || input.questionType === 'case_study';

  const assertionReason = applyAssertionReasonOptions(input.body);
  if (assertionReason) {
    return {
      body: assertionReason.stem.trim() || input.body,
      options: storedUsable ? stored : assertionReason.options,
      questionType: 'mcq',
    };
  }

  if (storedUsable) {
    let body = input.body;
    const stripped = stripMcqOptionsFromPrompt(body, stored);
    if (stripped?.trim() && stripped !== body) {
      body = /\\qquad/i.test(stripped)
        ? stripped.slice(0, stripped.search(/\\qquad/i)).trim() || stripped
        : stripped;
    } else if (/\\qquad/i.test(body)) {
      const cut = body.search(/\\qquad/i);
      if (cut >= 0) body = body.slice(0, cut).trim() || body;
    }
    return {
      body: sanitizeMcqStem(body),
      options: stored,
      questionType: 'mcq',
    };
  }

  if (skipMcqReparse) {
    return {
      body: input.body,
      options: stored.length ? stored : undefined,
      questionType: input.questionType,
    };
  }

  const needsMcqReparse = !stored.length || /\\qquad/i.test(input.body);
  if (!needsMcqReparse && stored.length >= 2) {
    return { body: input.body, options: stored, questionType: 'mcq' };
  }

  if (needsMcqReparse) {
    const parsedMcq = parseMcqBody(input.body);
    if (
      (parsedMcq?.options.length ?? 0) >= 2 &&
      !mcqOptionsLookTruncated(parsedMcq!.options)
    ) {
      return {
        body: parsedMcq!.stem.trim() || input.body,
        options: parsedMcq!.options,
        questionType: 'mcq',
      };
    }
    const boundary = extractMcqOptionsByLabelBoundaries(input.body);
    if (mcqBoundaryOptionsAreReliable(boundary, input.body)) {
      let body = stripMcqOptionsFromPrompt(input.body, boundary);
      if (/\\qquad/i.test(body)) {
        const cut = body.search(/\\qquad/i);
        if (cut >= 0) body = body.slice(0, cut).trim();
      }
      return {
        body: sanitizeMcqStem(body),
        options: boundary,
        questionType: 'mcq',
      };
    }
  }

  return {
    body: input.body,
    options: stored.length ? stored : undefined,
    questionType: input.questionType,
  };
}
