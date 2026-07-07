export const DAILY_FEATURE_CHANNELS = {
  flushNow: "daily-features:flush-now",
  uploadToday: "daily-features:upload-today",
  fetchLatest: "daily-features:fetch-latest",
  fetchHistory: "daily-features:fetch-history",
  fetchDashboard: "daily-features:fetch-dashboard",
} as const;

export const LIVE_STATS_CHANNELS = {
  fetchCurrent: "live-stats:fetch-current",
  updated: "live-stats:updated",
} as const;

export const CONSENT_CHANNELS = {
  get: "consent:get",
  grant: "consent:grant",
  decline: "consent:decline",
  sendCaregiverInvite: "consent:send-caregiver-invite",
} as const;
