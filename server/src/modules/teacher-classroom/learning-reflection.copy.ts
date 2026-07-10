export const REMEMBER_QUOTE =
  'Your homework is not a measure of your intelligence. It is evidence of what you\'ve learned today and what you\'re ready to learn next.';

export const FOOTER_QUOTE =
  'This homework shows where you are today—not where you can be tomorrow. Every mistake is a clue, and every revision is a step forward.';

export const SNAPSHOT_SUBTEXT =
  'Understanding grows through practice. Every assignment helps your brain build stronger connections.';

export const NEXT_OPPORTUNITY_HABIT_LINE =
  'Improving this one habit will make the biggest difference next time.';

const FORBIDDEN_PATTERNS = [
  /\byou(?:'re| are) (?:smart|talented|a natural|brilliant|genius)\b/i,
  /\byou must be (?:smart|talented|a natural|brilliant|genius)\b/i,
  /\byou(?:'re| are) (?:bad|terrible|hopeless) at\b/i,
  /\bnot a math person\b/i,
  /^(?:good job|well done|keep it up|great effort)[!.]?$/i,
  /\byou lost \d+ marks?\b/i,
];

const GENERIC_STRENGTH_PATTERNS = [
  /shows effort across attempted questions/i,
  /^(?:good|nice) (?:work|job)[!.]?$/i,
  /^well done[!.]?$/i,
];

const ACTIONABLE_NEXT_PATTERNS = [
  /\b(check|review|practice|try|rework|show|write|verify|compare|identify|focus|work on)\b/i,
  /\b(step|question|calculation|method|strategy|working|answer)\b/i,
];

export const DEFAULT_STRENGTH =
  'You attempted the problems and showed your working—this gives us something concrete to build on.';

export const DEFAULT_NEXT_OPPORTUNITY =
  'Pick one question you missed and rework it step by step before your next assignment.';

export function growthMessage(kind: 'first' | 'improving' | 'declining' | 'stable'): string {
  switch (kind) {
    case 'first':
      return 'This is your first completed homework on this topic—your journey starts here.';
    case 'improving':
      return 'Improving — your practice is paying off.';
    case 'declining':
      return 'A challenging step—but every challenge reveals what to learn next.';
    case 'stable':
      return 'Steady progress — small consistent steps build lasting understanding.';
    default:
      return '';
  }
}

export function understandingSubtext(level: 'strong' | 'developing' | 'building'): string {
  switch (level) {
    case 'strong':
      return 'Your understanding of this topic is solid today.';
    case 'developing':
      return "You're building understanding—keep practicing.";
    case 'building':
      return "You're at the start of this topic—every step counts.";
    default:
      return SNAPSHOT_SUBTEXT;
  }
}

function passesGuardrails(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length < 12) return false;
  return !FORBIDDEN_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function isSpecificStrength(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 20) return false;
  if (GENERIC_STRENGTH_PATTERNS.some((pattern) => pattern.test(trimmed))) return false;
  return passesGuardrails(trimmed);
}

function isActionableNext(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 15) return false;
  if (!passesGuardrails(trimmed)) return false;
  return ACTIONABLE_NEXT_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function validateStrength(raw: string | null | undefined): string {
  if (raw && isSpecificStrength(raw)) return raw.trim();
  return DEFAULT_STRENGTH;
}

export function validateNextOpportunity(
  raw: string | null | undefined,
  fallbackGap?: string | null,
): string {
  if (raw && isActionableNext(raw)) return raw.trim();
  if (fallbackGap && isActionableNext(fallbackGap)) return fallbackGap.trim();
  return DEFAULT_NEXT_OPPORTUNITY;
}

export function wrapNextOpportunity(nextStep: string): string {
  return nextStep;
}
