import { randomUUID as createRandomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { SessionLinguisticStats } from "../features/linguistic";
import type { SessionFeatureRecord } from "../features/session";
import { DAILY_FEATURE_SCHEMA_VERSION, type DailyFeatureVector } from "./dailyFeatureClient";

const DAY_STATE_DIR = "day-state";
const IDENTITY_DIR = "identity";
const DEVICE_ID_FILE = "device-id.json";
const MONITORED_USER_ID_FILE = "monitored-user-id.json";
const CAPTURED_LOCAL_SOURCE = "captured_local";

export interface DayState {
  local_date: string;
  updated_at: string;
  sessions: SessionFeatureRecord[];
}

export interface JsonDayStateStoreOptions {
  userDataPath: string;
  now?: () => Date;
}

export interface BuildDailyFeatureVectorOptions {
  userId: string;
  localDate: string;
  deviceId: string;
  sessions: SessionFeatureRecord[];
}

export interface LoadOrCreateDeviceIdOptions {
  userDataPath: string;
  randomUUID?: () => string;
  now?: () => Date;
}

export type LoadOrCreateMonitoredUserIdOptions = LoadOrCreateDeviceIdOptions;

export class JsonDayStateStore {
  private readonly userDataPath: string;
  private readonly now: () => Date;

  constructor(options: JsonDayStateStoreOptions) {
    this.userDataPath = options.userDataPath;
    this.now = options.now ?? (() => new Date());
  }

  async appendClosedSession(session: SessionFeatureRecord): Promise<void> {
    const localDate = localDateForTimestamp(session.endedAt);
    const state = await this.loadDayState(localDate);
    const existingIndex = state.sessions.findIndex(
      (stored) => stored.sessionId === session.sessionId && stored.startedAt === session.startedAt,
    );
    const sessions =
      existingIndex === -1
        ? [...state.sessions, session]
        : state.sessions.map((stored, index) => (index === existingIndex ? session : stored));

    await this.writeDayState({
      local_date: localDate,
      updated_at: this.now().toISOString(),
      sessions,
    });
  }

  async loadDayState(localDate: string): Promise<DayState> {
    try {
      const contents = await readFile(this.getDayStatePath(localDate), "utf8");
      const parsed = JSON.parse(contents) as unknown;
      return normalizeDayState(parsed, localDate, this.now);
    } catch (error) {
      if (isMissingFileError(error)) {
        return emptyDayState(localDate, this.now);
      }
      throw error;
    }
  }

  async buildDailyFeatureVector(
    localDate: string,
    deviceId: string,
    userId: string,
  ): Promise<DailyFeatureVector> {
    const state = await this.loadDayState(localDate);
    return buildDailyFeatureVectorFromSessions({
      userId,
      localDate,
      deviceId,
      sessions: state.sessions,
    });
  }

  private async writeDayState(state: DayState): Promise<void> {
    await mkdir(path.join(this.userDataPath, DAY_STATE_DIR), { recursive: true });
    await writeFile(this.getDayStatePath(state.local_date), `${JSON.stringify(state, null, 2)}\n`);
  }

  private getDayStatePath(localDate: string): string {
    return path.join(this.userDataPath, DAY_STATE_DIR, `${localDate}.json`);
  }
}

export function buildDailyFeatureVectorFromSessions(
  options: BuildDailyFeatureVectorOptions,
): DailyFeatureVector {
  const sessions = options.sessions;
  const sessionCount = sessions.length;
  const totalDurationMs = sum(sessions.map((session) => session.durationMs));
  const activeMinutes = totalDurationMs / 60_000;
  const sessionDurationsMinutes = sessions.map((session) => session.durationMs / 60_000);
  const keystrokeCount = sum(sessions.map((session) => session.keystrokeCount));
  const backspaceCount = sum(sessions.map((session) => session.backspaceCount));
  const pauseCount = sum(sessions.map((session) => session.pauseCount));
  const flightTimeSamples = sessions.flatMap((session) => session.flightTimeSamplesMs);
  const holdTimeSamples = sessions.flatMap((session) => session.holdTimeSamplesMs);
  const mouseSpeedSamples = sessions.flatMap((session) => session.mouseSpeedSamples);
  const mousePauseDurationSamples = sessions.flatMap(
    (session) => session.mousePauseDurationSamplesMs,
  );
  const mousePathEfficiencySamples = sessions.flatMap(
    (session) => session.mousePathEfficiencySamples,
  );
  const mouseClickCount = sum(sessions.map((session) => session.mouseClickCount));
  const linguisticGroup = buildLinguisticFeatureGroup(sessions);

  return {
    user_id: options.userId,
    device_id: options.deviceId,
    date: options.localDate,
    schema_version: DAILY_FEATURE_SCHEMA_VERSION,
    feature_groups: {
      keystroke: {
        flight_time_median_ms: metricOrZero(median(flightTimeSamples)),
        flight_time_iqr_ms: metricOrZero(iqr(flightTimeSamples)),
        hold_time_median_ms: metricOrZero(median(holdTimeSamples)),
        hold_time_iqr_ms: metricOrZero(iqr(holdTimeSamples)),
        typing_speed_keys_per_min: activeMinutes > 0 ? keystrokeCount / activeMinutes : 0,
        backspace_rate_per_100_keys: per100(backspaceCount, keystrokeCount),
        pause_rate_per_100_keys: per100(pauseCount, keystrokeCount),
      },
      mouse: {
        movement_speed_mean: metricOrZero(mean(mouseSpeedSamples)),
        movement_speed_variability: metricOrZero(stddev(mouseSpeedSamples)),
        path_efficiency: metricOrZero(mean(mousePathEfficiencySamples)),
        pause_count: sum(sessions.map((session) => session.mousePauseCount)),
        pause_duration_mean_ms: metricOrZero(mean(mousePauseDurationSamples)),
        click_rate_per_min: activeMinutes > 0 ? mouseClickCount / activeMinutes : 0,
        movement_count: sum(sessions.map((session) => session.mouseMovementCount)),
      },
      usage: {
        active_minutes: activeMinutes,
        session_count: sessionCount,
        session_length_mean_minutes: sessionCount > 0 ? activeMinutes / sessionCount : 0,
        routine_variability: boundedUnit(coefficientOfVariation(sessionDurationsMinutes)),
      },
      ...(linguisticGroup ? { linguistic: linguisticGroup } : {}),
    },
    quality: {
      usable_day: sessionCount > 0,
      session_count: sessionCount,
      source: CAPTURED_LOCAL_SOURCE,
    },
  };
}

// Pools per-session linguistic sufficient statistics into the canonical
// linguistic feature group (docs/SCHEMAS.md). Returns undefined on days with
// no captured words: an absent group means "no writing signal today", whereas
// zero-filled metrics would read as maximal decline to the detector.
// semantic_coherence_global is deliberately not emitted (deferred, plan §3.2).
function buildLinguisticFeatureGroup(
  sessions: SessionFeatureRecord[],
): Record<string, number> | undefined {
  const stats = sessions.flatMap((session) => (session.linguistic ? [session.linguistic] : []));
  const wordCount = sum(stats.map((entry) => entry.wordCount));
  if (wordCount === 0) {
    return undefined;
  }

  const sentenceCount = sum(stats.map((entry) => entry.sentenceCount));
  const nounCount = sum(stats.map((entry) => entry.nounCount));
  const mattrWordCount = sum(stats.map((entry) => entry.mattrWordCount));

  return {
    idea_density_per_10_words: (sum(stats.map((entry) => entry.propositionCount)) / wordCount) * 10,
    mattr:
      mattrWordCount > 0 ? sum(stats.map((entry) => entry.mattrWeightedSum)) / mattrWordCount : 0,
    pronoun_noun_ratio:
      nounCount > 0 ? sum(stats.map((entry) => entry.pronounCount)) / nounCount : 0,
    mean_sentence_length_words: sentenceCount > 0 ? wordCount / sentenceCount : 0,
    self_correction_rate_per_100_words: per100(
      sum(stats.map((entry) => entry.selfCorrectionCount)),
      wordCount,
    ),
  };
}

export async function loadOrCreateDeviceId(options: LoadOrCreateDeviceIdOptions): Promise<string> {
  return loadOrCreateIdentityId(options, DEVICE_ID_FILE, "dev");
}

export async function loadOrCreateMonitoredUserId(
  options: LoadOrCreateMonitoredUserIdOptions,
): Promise<string> {
  return loadOrCreateIdentityId(options, MONITORED_USER_ID_FILE, "usr");
}

async function loadOrCreateIdentityId(
  options: LoadOrCreateDeviceIdOptions,
  fileName: string,
  prefix: "dev" | "usr",
): Promise<string> {
  const identityDir = path.join(options.userDataPath, IDENTITY_DIR);
  const identityPath = path.join(identityDir, fileName);
  const propertyName = prefix === "dev" ? "device_id" : "user_id";

  try {
    const contents = await readFile(identityPath, "utf8");
    const parsed = JSON.parse(contents) as unknown;
    const storedId = readStringProperty(parsed, propertyName);
    if (storedId) {
      return storedId;
    }
  } catch (error) {
    if (!isMissingFileError(error)) {
      throw error;
    }
  }

  const randomUUID = options.randomUUID ?? createRandomUUID;
  const now = options.now ?? (() => new Date());
  const id = `${prefix}_${randomUUID()}`;
  await mkdir(identityDir, { recursive: true });
  await writeFile(
    identityPath,
    `${JSON.stringify({ [propertyName]: id, created_at: now().toISOString() }, null, 2)}\n`,
  );
  return id;
}

export function localDateForTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  return [
    date.getFullYear().toString().padStart(4, "0"),
    (date.getMonth() + 1).toString().padStart(2, "0"),
    date.getDate().toString().padStart(2, "0"),
  ].join("-");
}

function emptyDayState(localDate: string, now: () => Date): DayState {
  return {
    local_date: localDate,
    updated_at: now().toISOString(),
    sessions: [],
  };
}

function normalizeDayState(value: unknown, localDate: string, now: () => Date): DayState {
  if (!isRecord(value)) {
    return emptyDayState(localDate, now);
  }

  const storedDate = readStringProperty(value, "local_date") ?? localDate;
  const updatedAt = readStringProperty(value, "updated_at") ?? now().toISOString();
  const sessionsValue = value.sessions;
  const sessions = Array.isArray(sessionsValue)
    ? sessionsValue.flatMap((session) => {
        const normalized = normalizeSessionFeatureRecord(session);
        return normalized ? [normalized] : [];
      })
    : [];

  return {
    local_date: storedDate,
    updated_at: updatedAt,
    sessions,
  };
}

function normalizeSessionFeatureRecord(value: unknown): SessionFeatureRecord | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const sessionId = readStringProperty(value, "sessionId");
  const startedAt = readNumberProperty(value, "startedAt");
  const endedAt = readNumberProperty(value, "endedAt");
  const durationMs = readNumberProperty(value, "durationMs");
  const keystrokeCount = readNumberProperty(value, "keystrokeCount");
  const backspaceCount = readNumberProperty(value, "backspaceCount");

  if (
    sessionId === undefined ||
    startedAt === undefined ||
    endedAt === undefined ||
    durationMs === undefined ||
    keystrokeCount === undefined ||
    backspaceCount === undefined
  ) {
    return undefined;
  }

  const linguistic = normalizeLinguisticStats(value.linguistic);

  return {
    sessionId,
    startedAt,
    endedAt,
    durationMs,
    keystrokeCount,
    backspaceCount,
    pauseCount: readNumberProperty(value, "pauseCount") ?? 0,
    flightTimeSamplesMs: readNumberArrayProperty(value, "flightTimeSamplesMs"),
    holdTimeSamplesMs: readNumberArrayProperty(value, "holdTimeSamplesMs"),
    flightTimeMedianMs: readNullableNumberProperty(value, "flightTimeMedianMs"),
    flightTimeIqrMs: readNullableNumberProperty(value, "flightTimeIqrMs"),
    holdTimeMedianMs: readNullableNumberProperty(value, "holdTimeMedianMs"),
    holdTimeIqrMs: readNullableNumberProperty(value, "holdTimeIqrMs"),
    typingSpeedKeysPerMin: readNumberProperty(value, "typingSpeedKeysPerMin") ?? 0,
    backspaceRatePer100: readNumberProperty(value, "backspaceRatePer100") ?? 0,
    pauseRatePer100: readNumberProperty(value, "pauseRatePer100") ?? 0,
    mouseSpeedSamples: readNumberArrayProperty(value, "mouseSpeedSamples"),
    mouseSpeedMean: readNullableNumberProperty(value, "mouseSpeedMean"),
    mouseSpeedStdDev: readNullableNumberProperty(value, "mouseSpeedStdDev"),
    mousePauseCount: readNumberProperty(value, "mousePauseCount") ?? 0,
    mouseMovementCount: readNumberProperty(value, "mouseMovementCount") ?? 0,
    mousePauseDurationSamplesMs: readNumberArrayProperty(value, "mousePauseDurationSamplesMs"),
    mousePauseDurationMeanMs: readNullableNumberProperty(value, "mousePauseDurationMeanMs"),
    mousePathEfficiencySamples: readNumberArrayProperty(value, "mousePathEfficiencySamples"),
    pathEfficiency: readNullableNumberProperty(value, "pathEfficiency"),
    mouseClickCount: readNumberProperty(value, "mouseClickCount") ?? 0,
    clickRatePerMin: readNumberProperty(value, "clickRatePerMin") ?? 0,
    ...(linguistic ? { linguistic } : {}),
  };
}

function normalizeLinguisticStats(value: unknown): SessionLinguisticStats | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  return {
    wordCount: readNumberProperty(value, "wordCount") ?? 0,
    sentenceCount: readNumberProperty(value, "sentenceCount") ?? 0,
    propositionCount: readNumberProperty(value, "propositionCount") ?? 0,
    pronounCount: readNumberProperty(value, "pronounCount") ?? 0,
    nounCount: readNumberProperty(value, "nounCount") ?? 0,
    selfCorrectionCount: readNumberProperty(value, "selfCorrectionCount") ?? 0,
    mattrWeightedSum: readNumberProperty(value, "mattrWeightedSum") ?? 0,
    mattrWordCount: readNumberProperty(value, "mattrWordCount") ?? 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readStringProperty(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const property = value[key];
  return typeof property === "string" && property.length > 0 ? property : undefined;
}

function readNumberProperty(value: unknown, key: string): number | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const property = value[key];
  return typeof property === "number" && Number.isFinite(property) ? property : undefined;
}

function readNullableNumberProperty(value: unknown, key: string): number | null {
  if (!isRecord(value)) {
    return null;
  }

  const property = value[key];
  if (property === null) {
    return null;
  }

  return typeof property === "number" && Number.isFinite(property) ? property : null;
}

function readNumberArrayProperty(value: unknown, key: string): number[] {
  if (!isRecord(value)) {
    return [];
  }

  const property = value[key];
  return Array.isArray(property)
    ? property.filter((item): item is number => typeof item === "number" && Number.isFinite(item))
    : [];
}

function isMissingFileError(error: unknown): boolean {
  return isRecord(error) && error.code === "ENOENT";
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function per100(count: number, total: number): number {
  return total > 0 ? (count / total) * 100 : 0;
}

function mean(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  return sum(values) / values.length;
}

function variance(values: number[]): number | null {
  const valueMean = mean(values);
  if (valueMean === null) {
    return null;
  }

  return sum(values.map((value) => (value - valueMean) ** 2)) / values.length;
}

function stddev(values: number[]): number | null {
  const valueVariance = variance(values);
  return valueVariance === null ? null : Math.sqrt(valueVariance);
}

function coefficientOfVariation(values: number[]): number {
  const valueMean = mean(values);
  const valueStddev = stddev(values);
  if (valueMean === null || valueMean <= 0 || valueStddev === null) {
    return 0;
  }

  return valueStddev / valueMean;
}

function iqr(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  if (values.length === 1) {
    return 0;
  }

  const sorted = sortAscending(values);
  const midpoint = Math.floor(sorted.length / 2);
  const lower = sorted.slice(0, midpoint);
  const upper = sorted.length % 2 === 0 ? sorted.slice(midpoint) : sorted.slice(midpoint + 1);
  const lowerMedian = median(lower);
  const upperMedian = median(upper);

  if (lowerMedian === null || upperMedian === null) {
    return null;
  }

  return upperMedian - lowerMedian;
}

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  const sorted = sortAscending(values);
  const midpoint = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 1) {
    return sorted[midpoint] ?? null;
  }

  const left = sorted[midpoint - 1];
  const right = sorted[midpoint];
  if (left === undefined || right === undefined) {
    return null;
  }

  return (left + right) / 2;
}

function sortAscending(values: number[]): number[] {
  return [...values].sort((left, right) => left - right);
}

function metricOrZero(value: number | null): number {
  return value ?? 0;
}

function boundedUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}
