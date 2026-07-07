import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { SessionFeatureRecord } from "../src/features/session";
import {
  JsonDayStateStore,
  buildDailyFeatureVectorFromSessions,
  loadOrCreateDeviceId,
  loadOrCreateMonitoredUserId,
  localDateForTimestamp,
} from "../src/sync/dayStore";
import { hasProhibitedRawFields } from "../src/sync/dailyFeatureClient";

describe("day-state store and rollup", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.map((dir) => rm(dir, { force: true, recursive: true })));
    tempDirs.length = 0;
  });

  it("persists closed sessions under the local close date and reloads them", async () => {
    const userDataPath = await makeTempDir();
    const store = new JsonDayStateStore({ userDataPath });
    const closeTimestamp = new Date(2026, 6, 5, 0, 5, 0).getTime();
    const session = makeSession({
      sessionId: "session-after-midnight",
      startedAt: new Date(2026, 6, 4, 23, 58, 0).getTime(),
      endedAt: closeTimestamp,
    });
    const closeDate = localDateForTimestamp(closeTimestamp);

    await store.appendClosedSession(session);

    const storedJson = await readFile(
      path.join(userDataPath, "day-state", `${closeDate}.json`),
      "utf8",
    );
    const persisted = JSON.parse(storedJson) as { local_date: string; sessions: unknown[] };
    expect(persisted.local_date).toBe(closeDate);
    expect(persisted.sessions).toHaveLength(1);

    const reloadedStore = new JsonDayStateStore({ userDataPath });
    const reloaded = await reloadedStore.loadDayState(closeDate);
    expect(reloaded.sessions).toEqual([session]);
  });

  it("rolls up daily vectors by pooling samples, summing counts, and recomputing rates", () => {
    const firstSession = makeSession({
      sessionId: "session-1",
      durationMs: 60_000,
      keystrokeCount: 3,
      backspaceCount: 1,
      pauseCount: 1,
      flightTimeSamplesMs: [120, 180],
      holdTimeSamplesMs: [70],
      mouseSpeedSamples: [10, 20],
      mousePauseCount: 1,
      mouseMovementCount: 4,
      mousePauseDurationSamplesMs: [1_000],
      mousePathEfficiencySamples: [0.5, 1],
      mouseClickCount: 2,
    });
    const secondSession = makeSession({
      sessionId: "session-2",
      startedAt: 2_000,
      endedAt: 62_000,
      durationMs: 60_000,
      keystrokeCount: 2,
      backspaceCount: 0,
      pauseCount: 1,
      flightTimeSamplesMs: [90, 300],
      holdTimeSamplesMs: [100, 120, 140],
      mouseSpeedSamples: [30],
      mousePauseCount: 2,
      mouseMovementCount: 5,
      mousePauseDurationSamplesMs: [3_000, 5_000],
      mousePathEfficiencySamples: [0.25],
      mouseClickCount: 4,
    });

    const vector = buildDailyFeatureVectorFromSessions({
      userId: "usr_real_001",
      localDate: "2026-07-04",
      deviceId: "dev_real_001",
      sessions: [firstSession, secondSession],
    });

    expect(vector).toMatchObject({
      user_id: "usr_real_001",
      device_id: "dev_real_001",
      date: "2026-07-04",
      feature_groups: {
        keystroke: {
          flight_time_median_ms: 150,
          flight_time_iqr_ms: 135,
          hold_time_median_ms: 110,
          hold_time_iqr_ms: 45,
          typing_speed_keys_per_min: 2.5,
          backspace_rate_per_100_keys: 20,
          pause_rate_per_100_keys: 40,
        },
        usage: {
          active_minutes: 2,
          session_count: 2,
          session_length_mean_minutes: 1,
          routine_variability: 0,
        },
      },
      quality: {
        usable_day: true,
        session_count: 2,
        source: "captured_local",
      },
    });
    expect(vector.feature_groups.mouse.movement_speed_mean).toBe(20);
    expect(vector.feature_groups.mouse.movement_speed_variability).toBeCloseTo(8.165, 3);
    expect(vector.feature_groups.mouse.path_efficiency).toBeCloseTo(0.583, 3);
    expect(vector.feature_groups.mouse.pause_count).toBe(3);
    expect(vector.feature_groups.mouse.pause_duration_mean_ms).toBe(3_000);
    expect(vector.feature_groups.mouse.click_rate_per_min).toBe(3);
    expect(vector.feature_groups.mouse.movement_count).toBe(9);
    expect(vector.feature_groups).not.toHaveProperty("linguistic");
    expect(hasProhibitedRawFields(vector)).toBe(false);
  });

  it("pools linguistic sufficient statistics into the canonical linguistic group", () => {
    const vector = buildDailyFeatureVectorFromSessions({
      userId: "usr_real_001",
      localDate: "2026-07-07",
      deviceId: "dev_real_001",
      sessions: [
        makeSession({
          sessionId: "session-1",
          linguistic: {
            wordCount: 10,
            sentenceCount: 2,
            propositionCount: 5,
            pronounCount: 2,
            nounCount: 4,
            selfCorrectionCount: 1,
            mattrWeightedSum: 8,
            mattrWordCount: 10,
          },
        }),
        makeSession({
          sessionId: "session-2",
          startedAt: 2_000,
          linguistic: {
            wordCount: 30,
            sentenceCount: 3,
            propositionCount: 12,
            pronounCount: 3,
            nounCount: 6,
            selfCorrectionCount: 2,
            mattrWeightedSum: 18,
            mattrWordCount: 30,
          },
        }),
        makeSession({ sessionId: "session-3", startedAt: 3_000 }),
      ],
    });

    expect(vector.feature_groups.linguistic).toEqual({
      idea_density_per_10_words: 4.25,
      mattr: 0.65,
      pronoun_noun_ratio: 0.5,
      mean_sentence_length_words: 8,
      self_correction_rate_per_100_words: 7.5,
    });
    expect(vector.feature_groups.linguistic).not.toHaveProperty("semantic_coherence_global");
    expect(hasProhibitedRawFields(vector)).toBe(false);
  });

  it("round-trips linguistic session stats through day-state persistence", async () => {
    const userDataPath = await makeTempDir();
    const store = new JsonDayStateStore({ userDataPath });
    const session = makeSession({
      sessionId: "session-linguistic",
      linguistic: {
        wordCount: 20,
        sentenceCount: 4,
        propositionCount: 9,
        pronounCount: 3,
        nounCount: 6,
        selfCorrectionCount: 2,
        mattrWeightedSum: 15,
        mattrWordCount: 20,
      },
    });
    const localDate = localDateForTimestamp(session.endedAt);

    await store.appendClosedSession(session);
    const reloaded = await new JsonDayStateStore({ userDataPath }).loadDayState(localDate);

    expect(reloaded.sessions).toEqual([session]);

    const vector = buildDailyFeatureVectorFromSessions({
      userId: "usr_real_001",
      localDate,
      deviceId: "dev_real_001",
      sessions: reloaded.sessions,
    });
    expect(vector.feature_groups.linguistic).toEqual({
      idea_density_per_10_words: 4.5,
      mattr: 0.75,
      pronoun_noun_ratio: 0.5,
      mean_sentence_length_words: 5,
      self_correction_rate_per_100_words: 10,
    });
  });

  it("creates a device id once in userData and reuses it across runs", async () => {
    const userDataPath = await makeTempDir();

    const first = await loadOrCreateDeviceId({
      userDataPath,
      randomUUID: () => "11111111-2222-4333-8444-555555555555",
    });
    const second = await loadOrCreateDeviceId({
      userDataPath,
      randomUUID: () => "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    });

    expect(first).toBe("dev_11111111-2222-4333-8444-555555555555");
    expect(second).toBe(first);
    await expect(
      readFile(path.join(userDataPath, "identity", "device-id.json"), "utf8"),
    ).resolves.toContain(first);
  });

  it("creates a monitored user id once in userData and reuses it across runs", async () => {
    const userDataPath = await makeTempDir();

    const first = await loadOrCreateMonitoredUserId({
      userDataPath,
      randomUUID: () => "11111111-2222-4333-8444-555555555555",
    });
    const second = await loadOrCreateMonitoredUserId({
      userDataPath,
      randomUUID: () => "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    });

    expect(first).toBe("usr_11111111-2222-4333-8444-555555555555");
    expect(second).toBe(first);
    await expect(
      readFile(path.join(userDataPath, "identity", "monitored-user-id.json"), "utf8"),
    ).resolves.toContain(first);
  });

  async function makeTempDir(): Promise<string> {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "cf-day-store-"));
    tempDirs.push(tempDir);
    return tempDir;
  }
});

function makeSession(overrides: Partial<SessionFeatureRecord> = {}): SessionFeatureRecord {
  const startedAt = overrides.startedAt ?? 1_000;
  const endedAt = overrides.endedAt ?? startedAt + (overrides.durationMs ?? 60_000);
  const durationMs = overrides.durationMs ?? endedAt - startedAt;

  return {
    sessionId: "session-1",
    startedAt,
    endedAt,
    durationMs,
    keystrokeCount: 1,
    backspaceCount: 0,
    pauseCount: 0,
    flightTimeSamplesMs: [],
    holdTimeSamplesMs: [],
    flightTimeMedianMs: null,
    flightTimeIqrMs: null,
    holdTimeMedianMs: null,
    holdTimeIqrMs: null,
    typingSpeedKeysPerMin: 1,
    backspaceRatePer100: 0,
    pauseRatePer100: 0,
    mouseSpeedSamples: [],
    mouseSpeedMean: null,
    mouseSpeedStdDev: null,
    mousePauseCount: 0,
    mouseMovementCount: 0,
    mousePauseDurationSamplesMs: [],
    mousePauseDurationMeanMs: null,
    mousePathEfficiencySamples: [],
    pathEfficiency: null,
    mouseClickCount: 0,
    clickRatePerMin: 0,
    ...overrides,
  };
}
