export const DAILY_FEATURE_CHANNELS = {
  sendCanned: "daily-features:send-canned",
  fetchLatest: "daily-features:fetch-latest",
} as const;

export const LIVE_STATS_CHANNELS = {
  fetchCurrent: "live-stats:fetch-current",
  updated: "live-stats:updated",
} as const;
