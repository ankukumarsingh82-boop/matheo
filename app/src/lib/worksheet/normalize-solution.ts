/** Strip step numbering the UI will add via ordered list. */
export function stripSolutionStepPrefix(step: string): string {
  let s = step.trim();
  const patterns = [/^\d+[\.\)]\s+/, /^step\s+\d+[\.\):\-]\s+/i, /^\(\d+\)\s+/];
  for (const re of patterns) {
    if (re.test(s)) {
      s = s.replace(re, '');
      break;
    }
  }
  return s.trim();
}

export function prepareSolutionSteps(steps: string[]): string[] {
  return steps.map((step) => stripSolutionStepPrefix(step)).filter(Boolean);
}
