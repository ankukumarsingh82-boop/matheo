export type FeedbackStyle = 'en' | 'hinglish';

const STORAGE_KEY = 'mathema.feedbackStyle';

export function readFeedbackStyle(): FeedbackStyle {
  if (typeof window === 'undefined') return 'en';
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'hinglish' ? 'hinglish' : 'en';
  } catch {
    return 'en';
  }
}

export function writeFeedbackStyle(style: FeedbackStyle): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, style);
  } catch {
    // Ignore quota / private-mode failures; in-memory state still works.
  }
}
