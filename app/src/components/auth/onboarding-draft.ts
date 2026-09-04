const PENDING_ONBOARDING_KEY = 'mathema.onboarding.pending';

export type IdentifierChannel = 'email' | 'phone';
export type OnboardingRole = 'STUDENT' | 'TEACHER';

export type PendingOnboardingDraft = {
  email?: string;
  phone?: string;
  channel?: IdentifierChannel;
  ticket?: string;
  role?: OnboardingRole;
  name?: string;
  language?: string;
  entryPoint?: string;
  awaitingVerification?: boolean;
};

export function loadPendingDraft(): PendingOnboardingDraft {
  try {
    const raw = sessionStorage.getItem(PENDING_ONBOARDING_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PendingOnboardingDraft;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function savePendingDraft(partial: PendingOnboardingDraft) {
  try {
    sessionStorage.setItem(PENDING_ONBOARDING_KEY, JSON.stringify({ ...loadPendingDraft(), ...partial }));
  } catch {
    return;
  }
}

export function clearPendingDraft() {
  try {
    sessionStorage.removeItem(PENDING_ONBOARDING_KEY);
  } catch {
    return;
  }
}
