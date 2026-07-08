import type { MobileFeatureVector } from "../types";

const LONG_PAUSE_MS = 1_500;
const MAX_REASONABLE_INTERVAL_MS = 30_000;
const SCHEMA_VERSION = "2026-07-08-mobile-local";

export interface FingerInputSample {
  type: "start" | "move" | "end";
  timestampMs: number;
  x: number;
  y: number;
}

export interface FingerStatsSnapshot {
  touchCount: number;
  gestureCount: number;
  fingerCadenceMedianMs: number | null;
  fingerCadenceIqrMs: number | null;
  pressDurationMedianMs: number | null;
  pressDurationIqrMs: number | null;
  tapRatePerMin: number;
  longPauseRatePer100Touches: number;
  touchSpeedMean: number | null;
  touchSpeedVariability: number | null;
  pathEfficiency: number | null;
  touchPauseCount: number;
  activeSeconds: number;
  updatedAt: number | null;
  captureStatus: "waiting" | "active";
}

interface PointInProgress {
  x: number;
  y: number;
  timestampMs: number;
}

interface GestureInProgress {
  first: PointInProgress;
  last: PointInProgress;
  totalDistance: number;
}

interface FingerTrackerState {
  startedAt: number | null;
  updatedAt: number | null;
  lastTouchStartAt: number | null;
  currentTouchStartAt: number | null;
  currentGesture: GestureInProgress | null;
  touchCount: number;
  gestureCount: number;
  touchPauseCount: number;
  cadenceIntervalsMs: number[];
  pressDurationsMs: number[];
  speedSamplesPxPerSec: number[];
  pathEfficiencies: number[];
}

export interface FingerSessionTracker {
  ingest: (sample: FingerInputSample) => FingerStatsSnapshot;
  snapshot: () => FingerStatsSnapshot;
  reset: () => FingerStatsSnapshot;
}

export function createFingerSessionTracker(): FingerSessionTracker {
  let state = createInitialState();

  const snapshot = (): FingerStatsSnapshot => buildSnapshot(state);

  return {
    ingest(sample: FingerInputSample): FingerStatsSnapshot {
      if (!Number.isFinite(sample.timestampMs) || !Number.isFinite(sample.x) || !Number.isFinite(sample.y)) {
        return snapshot();
      }

      if (state.startedAt === null) {
        state.startedAt = sample.timestampMs;
      }
      state.updatedAt = sample.timestampMs;

      if (sample.type === "start") {
        ingestStart(state, sample);
      } else if (sample.type === "move") {
        ingestMove(state, sample);
      } else {
        ingestEnd(state, sample);
      }

      return snapshot();
    },
    snapshot,
    reset(): FingerStatsSnapshot {
      state = createInitialState();
      return snapshot();
    },
  };
}

export function buildMobileDailyFeatureVector(
  snapshot: FingerStatsSnapshot,
  options: {
    userId?: string;
    deviceId?: string;
    now?: Date;
  } = {},
): MobileFeatureVector {
  const now = options.now ?? new Date();
  const featureGroups: MobileFeatureVector["feature_groups"] = {};
  const finger = compactNumbers({
    tap_interval_median_ms: snapshot.fingerCadenceMedianMs,
    tap_interval_iqr_ms: snapshot.fingerCadenceIqrMs,
    press_duration_median_ms: snapshot.pressDurationMedianMs,
    press_duration_iqr_ms: snapshot.pressDurationIqrMs,
    tap_rate_per_min: round2(snapshot.tapRatePerMin),
    long_pause_rate_per_100_touches: round2(snapshot.longPauseRatePer100Touches),
  });
  const touch = compactNumbers({
    movement_speed_mean: snapshot.touchSpeedMean,
    movement_speed_variability: snapshot.touchSpeedVariability,
    path_efficiency: snapshot.pathEfficiency,
    pause_count: snapshot.touchPauseCount,
    gesture_count: snapshot.gestureCount,
  });

  if (Object.keys(finger).length > 0) {
    featureGroups.finger = finger;
  }
  if (Object.keys(touch).length > 0) {
    featureGroups.touch = touch;
  }

  featureGroups.usage = {
    active_minutes: round2(snapshot.activeSeconds / 60),
    session_count: snapshot.touchCount > 0 ? 1 : 0,
    session_length_mean_minutes: round2(snapshot.activeSeconds / 60),
    routine_variability: 0,
  };

  return {
    user_id: options.userId ?? "usr_mobile_demo_001",
    device_id: options.deviceId ?? "dev_mobile_demo_001",
    date: now.toISOString().slice(0, 10),
    schema_version: SCHEMA_VERSION,
    feature_groups: featureGroups,
    quality: {
      usable_day: snapshot.touchCount > 0,
      session_count: snapshot.touchCount > 0 ? 1 : 0,
      source: "mobile_local_demo",
    },
  };
}

export function hasProhibitedMobileRawFields(value: unknown): boolean {
  const prohibited = new Set([
    "text",
    "raw_text",
    "touch_coordinates",
    "raw_touch_coordinates",
    "touch_path",
    "raw_touch_path",
    "touches",
    "raw_touches",
    "points",
    "pageX",
    "pageY",
    "locationX",
    "locationY",
    "x",
    "y",
    "keys",
    "key_sequence",
    "window_title",
    "document_name",
  ]);

  if (Array.isArray(value)) {
    return value.some((item) => hasProhibitedMobileRawFields(item));
  }

  if (value && typeof value === "object") {
    return Object.entries(value).some(
      ([key, nestedValue]) => prohibited.has(key) || hasProhibitedMobileRawFields(nestedValue),
    );
  }

  return false;
}

function ingestStart(state: FingerTrackerState, sample: FingerInputSample): void {
  if (state.lastTouchStartAt !== null) {
    const interval = sample.timestampMs - state.lastTouchStartAt;
    if (interval > 0 && interval <= MAX_REASONABLE_INTERVAL_MS) {
      state.cadenceIntervalsMs.push(interval);
    }
    if (interval >= LONG_PAUSE_MS) {
      state.touchPauseCount += 1;
    }
  }

  state.touchCount += 1;
  state.gestureCount += 1;
  state.lastTouchStartAt = sample.timestampMs;
  state.currentTouchStartAt = sample.timestampMs;
  const point = toPoint(sample);
  state.currentGesture = {
    first: point,
    last: point,
    totalDistance: 0,
  };
}

function ingestMove(state: FingerTrackerState, sample: FingerInputSample): void {
  const gesture = state.currentGesture;
  if (!gesture) {
    return;
  }

  const next = toPoint(sample);
  const elapsedMs = next.timestampMs - gesture.last.timestampMs;
  const distance = distanceBetween(gesture.last, next);
  if (elapsedMs > 0 && distance > 0) {
    gesture.totalDistance += distance;
    state.speedSamplesPxPerSec.push((distance / elapsedMs) * 1_000);
  }
  gesture.last = next;
}

function ingestEnd(state: FingerTrackerState, sample: FingerInputSample): void {
  if (state.currentTouchStartAt !== null && sample.timestampMs >= state.currentTouchStartAt) {
    state.pressDurationsMs.push(sample.timestampMs - state.currentTouchStartAt);
  }
  state.currentTouchStartAt = null;

  const gesture = state.currentGesture;
  if (gesture) {
    const finalPoint = toPoint(sample);
    const finalDistance = distanceBetween(gesture.last, finalPoint);
    const totalDistance = gesture.totalDistance + finalDistance;
    const displacement = distanceBetween(gesture.first, finalPoint);
    if (totalDistance > 0) {
      state.pathEfficiencies.push(clamp(displacement / totalDistance, 0, 1));
    }
  }
  state.currentGesture = null;
}

function buildSnapshot(state: FingerTrackerState): FingerStatsSnapshot {
  const activeSeconds =
    state.startedAt !== null && state.updatedAt !== null
      ? Math.max(0, (state.updatedAt - state.startedAt) / 1_000)
      : 0;
  const activeMinutes = activeSeconds > 0 ? activeSeconds / 60 : 0;
  const touchSpeedMean = mean(state.speedSamplesPxPerSec);

  return {
    touchCount: state.touchCount,
    gestureCount: state.gestureCount,
    fingerCadenceMedianMs: median(state.cadenceIntervalsMs),
    fingerCadenceIqrMs: iqr(state.cadenceIntervalsMs),
    pressDurationMedianMs: median(state.pressDurationsMs),
    pressDurationIqrMs: iqr(state.pressDurationsMs),
    tapRatePerMin: activeMinutes > 0 ? state.touchCount / activeMinutes : 0,
    longPauseRatePer100Touches: per100(state.touchPauseCount, state.touchCount),
    touchSpeedMean,
    touchSpeedVariability: standardDeviation(state.speedSamplesPxPerSec, touchSpeedMean),
    pathEfficiency: median(state.pathEfficiencies),
    touchPauseCount: state.touchPauseCount,
    activeSeconds,
    updatedAt: state.updatedAt,
    captureStatus: state.touchCount > 0 ? "active" : "waiting",
  };
}

function createInitialState(): FingerTrackerState {
  return {
    startedAt: null,
    updatedAt: null,
    lastTouchStartAt: null,
    currentTouchStartAt: null,
    currentGesture: null,
    touchCount: 0,
    gestureCount: 0,
    touchPauseCount: 0,
    cadenceIntervalsMs: [],
    pressDurationsMs: [],
    speedSamplesPxPerSec: [],
    pathEfficiencies: [],
  };
}

function compactNumbers(values: Record<string, number | null>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) =>
      typeof value === "number" && Number.isFinite(value) ? [[key, round2(value)]] : [],
    ),
  );
}

function toPoint(sample: FingerInputSample): PointInProgress {
  return {
    x: sample.x,
    y: sample.y,
    timestampMs: sample.timestampMs,
  };
}

function distanceBetween(a: PointInProgress, b: PointInProgress): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function per100(count: number, total: number): number {
  return total > 0 ? (count / total) * 100 : 0;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return round2(sorted[middle] ?? 0);
  }
  return round2(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
}

function iqr(values: readonly number[]): number | null {
  if (values.length < 2) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return round2(quantile(sorted, 0.75) - quantile(sorted, 0.25));
}

function quantile(sortedValues: readonly number[], q: number): number {
  if (sortedValues.length === 0) {
    return 0;
  }
  const position = (sortedValues.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const weight = position - lower;
  return (sortedValues[lower] ?? 0) * (1 - weight) + (sortedValues[upper] ?? 0) * weight;
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  return round2(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function standardDeviation(values: readonly number[], valuesMean: number | null): number | null {
  if (values.length < 2 || valuesMean === null) {
    return null;
  }
  const variance =
    values.reduce((sum, value) => sum + (value - valuesMean) ** 2, 0) /
    Math.max(1, values.length - 1);
  return round2(Math.sqrt(variance));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
