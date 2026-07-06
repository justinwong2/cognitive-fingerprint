export const DAILY_FEATURE_CHANNELS = {
  flushNow: "daily-features:flush-now",
  uploadToday: "daily-features:upload-today",
  fetchLatest: "daily-features:fetch-latest",
  fetchLatestDetection: "daily-features:fetch-latest-detection",
} as const;

export const LIVE_STATS_CHANNELS = {
  fetchCurrent: "live-stats:fetch-current",
  updated: "live-stats:updated",
} as const;
