export const CONSOLIDATION_EPISODE_THRESHOLD = Math.max(
  1,
  Number(process.env.CONSOLIDATION_EPISODE_THRESHOLD ?? 6) || 6,
);

/** Lookback window (days) when Job B scans episodes. */
export const CONSOLIDATION_LOOKBACK_DAYS = Math.max(
  1,
  Number(process.env.CONSOLIDATION_LOOKBACK_DAYS ?? 90) || 90,
);

export const TIER2_PROMPT_VERSION = 'tier2-narrative@1';
export const PERSONALIZATION_PACK_VERSION = 'personalization-context@1';
