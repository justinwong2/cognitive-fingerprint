import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createInputCapture } from "../src/features/capture";
import {
  createDailyFeatureRuntime,
  startPeriodicDailyFeatureFlush,
} from "../src/main/dailyFeatureIpc";
import { createSessionFeatureRecorder } from "../src/sync/sessionRecorder";
import { JsonDayStateStore } from "../src/sync/dayStore";
import { createDailyFeatureClient, hasProhibitedRawFields } from "../src/sync/dailyFeatureClient";

vi.mock("electron", () => ({
  app: {
    getPath: () => "",
  },
  ipcMain: {
    handle: vi.fn(),
  },
}));

describe("manual daily feature flush", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.map((dir) => rm(dir, { force: true, recursive: true })));
    tempDirs.length = 0;
  });

  it("force-closes the open captured session, re-rolls today, and uploads only aggregates", async () => {
    const userDataPath = await makeTempDir();
    const now = () => new Date(2026, 6, 5, 12, 0, 0);
    const sessionStartedAt = new Date(2026, 6, 5, 10, 0, 0).getTime();
    const store = new JsonDayStateStore({ userDataPath, now });
    const capture = createInputCapture();
    const recorder = createSessionFeatureRecorder(capture, store);
    const fetchCalls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const client = createDailyFeatureClient({
      apiBaseUrl: "http://localhost:8000",
      ingestionSecret: "local-dev-secret",
      fetchImpl(input, init) {
        fetchCalls.push({ input, init });
        return Promise.resolve(
          Response.json(
            {
              status: "accepted",
              user_id: "usr_demo_001",
              date: "2026-07-05",
            },
            { status: 202 },
          ),
        );
      },
    });
    const runtime = createDailyFeatureRuntime({
      client,
      dayStateStore: store,
      userDataPath,
      now,
      loadDeviceId: () => Promise.resolve("dev_real_001"),
      loadMonitoredUserId: () => Promise.resolve("usr_real_001"),
      forceCloseCurrentSession: () => recorder.forceCloseCurrentSession(),
    });

    capture.publishForTest({ type: "key-down", keycode: 30, timestamp: sessionStartedAt });
    capture.publishForTest({ type: "key-up", keycode: 30, timestamp: sessionStartedAt + 120 });
    capture.publishForTest({
      type: "mouse-down",
      button: 1,
      x: 0,
      y: 0,
      timestamp: sessionStartedAt + 200,
    });
    capture.publishForTest({
      type: "mouse-move",
      x: 3,
      y: 4,
      timestamp: sessionStartedAt + 1_200,
    });
    capture.publishForTest({
      type: "mouse-down",
      button: 2,
      x: 6,
      y: 8,
      timestamp: sessionStartedAt + 2_200,
    });

    await runtime.flushNow();
    await runtime.flushNow();

    expect(fetchCalls).toHaveLength(2);
    for (const call of fetchCalls) {
      expect(call.input).toBe("http://localhost:8000/v1/ingest/daily-features");
      expect(call.init?.method).toBe("POST");
      expect(call.init?.headers).toEqual({
        Authorization: "Bearer local-dev-secret",
        "Content-Type": "application/json",
      });
      if (typeof call.init?.body !== "string") {
        throw new Error("Expected a JSON string request body.");
      }

      const body = JSON.parse(call.init.body) as unknown;
      expect(body).toMatchObject({
        user_id: "usr_real_001",
        device_id: "dev_real_001",
        date: "2026-07-05",
        feature_groups: {
          keystroke: {
            hold_time_median_ms: 120,
          },
          mouse: {
            path_efficiency: 1,
            pause_duration_mean_ms: 0,
            movement_count: 2,
          },
          usage: {
            session_count: 1,
          },
        },
        quality: {
          usable_day: true,
          session_count: 1,
          source: "captured_local",
        },
      });
      expect(hasProhibitedRawFields(body)).toBe(false);
      expect(
        (body as { feature_groups: { mouse: { click_rate_per_min: number } } }).feature_groups.mouse
          .click_rate_per_min,
      ).toBeCloseTo(54.545, 3);
      expect(collectObjectKeys(body)).not.toEqual(
        expect.arrayContaining([
          "keycode",
          "button",
          "x",
          "y",
          "sessionId",
          "flightTimeSamplesMs",
          "holdTimeSamplesMs",
          "mouseSpeedSamples",
          "mousePauseDurationSamplesMs",
          "mousePathEfficiencySamples",
          "mouseClickCount",
        ]),
      );
    }

    recorder.stop();
  });

  it("flushes automatically on a low-frequency timer until stopped", async () => {
    const flushNow = vi.fn().mockResolvedValue({
      status: "accepted",
      user_id: "usr_demo_001",
      date: "2026-07-05",
    });
    let scheduledFlush: (() => void) | undefined;
    let scheduledDelay: number | undefined;
    let clearedTimer: unknown;

    const registration = startPeriodicDailyFeatureFlush(
      { flushNow },
      {
        intervalMs: 900_000,
        setIntervalImpl(handler, delay) {
          scheduledFlush = handler;
          scheduledDelay = delay;
          return "timer-id" as unknown as ReturnType<typeof setInterval>;
        },
        clearIntervalImpl(timer) {
          clearedTimer = timer;
        },
      },
    );

    expect(scheduledDelay).toBe(900_000);
    scheduledFlush?.();
    await Promise.resolve();

    expect(flushNow).toHaveBeenCalledTimes(1);

    registration.stop();

    expect(clearedTimer).toBe("timer-id");
  });

  async function makeTempDir(): Promise<string> {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "cf-manual-flush-"));
    tempDirs.push(tempDir);
    return tempDir;
  }
});

function collectObjectKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectObjectKeys(item));
  }

  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, nestedValue]) => [
      key,
      ...collectObjectKeys(nestedValue),
    ]);
  }

  return [];
}
