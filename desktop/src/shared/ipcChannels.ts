export const DAILY_FEATURE_CHANNELS = {
  flushNow: "daily-features:flush-now",
  uploadToday: "daily-features:upload-today",
  fetchLatest: "daily-features:fetch-latest",
  fetchHistory: "daily-features:fetch-history",
} as const;

export const DETECTION_CHANNELS = {
  fetchSelfStatus: "detection:fetch-self-status",
  fetchTrajectory: "detection:fetch-trajectory",
  sendTier2Alert: "detection:send-tier2-alert",
} as const;

export const LIVE_STATS_CHANNELS = {
  fetchCurrent: "live-stats:fetch-current",
  updated: "live-stats:updated",
} as const;

export const CONSENT_CHANNELS = {
  get: "consent:get",
  grant: "consent:grant",
  decline: "consent:decline",
} as const;
