import { describe, expect, it } from "vitest";

import {
  DEFAULT_SESSION_IDLE_TIMEOUT_MS,
  SessionFeatureTracker,
  type SessionFeatureRecord,
} from "../src/features/session";

describe("session feature tracker", () => {
  it("extends active sessions and starts a new session after the idle timeout", () => {
    const tracker = new SessionFeatureTracker();

    const first = tracker.ingest({ type: "key-down", keycode: 30, timestamp: 1_000 });
    const firstSessionId = first.currentSession?.sessionId;

    const active = tracker.ingest({
      type: "mouse-move",
      x: 10,
      y: 20,
      timestamp: 1_000 + DEFAULT_SESSION_IDLE_TIMEOUT_MS - 1,
    });

    expect(active.closedSession).toBeUndefined();
    expect(active.currentSession?.sessionId).toBe(firstSessionId);
    expect(active.currentSession?.lastActivityAt).toBe(1_000 + DEFAULT_SESSION_IDLE_TIMEOUT_MS - 1);

    const afterIdle = tracker.ingest({
      type: "key-down",
      keycode: 31,
      timestamp: 1_000 + 2 * DEFAULT_SESSION_IDLE_TIMEOUT_MS - 1,
    });

    expect(afterIdle.closedSession).toMatchObject({
      sessionId: firstSessionId,
      startedAt: 1_000,
      endedAt: 1_000 + DEFAULT_SESSION_IDLE_TIMEOUT_MS - 1,
    });
    expect(afterIdle.currentSession?.sessionId).not.toBe(firstSessionId);
    expect(afterIdle.currentSession?.keystrokeCount).toBe(1);
  });

  it("force-closes the current session on demand", () => {
    const tracker = new SessionFeatureTracker();

    tracker.ingest({ type: "key-down", keycode: 30, timestamp: 1_000 });
    tracker.ingest({ type: "key-up", keycode: 30, timestamp: 1_080 });

    const closed = tracker.forceCloseCurrentSession(2_000);

    expect(closed).toMatchObject({
      startedAt: 1_000,
      endedAt: 2_000,
      durationMs: 1_000,
      keystrokeCount: 1,
      holdTimeMedianMs: 80,
    });
    expect(tracker.getCurrentSession()).toBeUndefined();
    expect(tracker.forceCloseCurrentSession()).toBeUndefined();
  });

  it("does not pair flight or hold timings across a session boundary", () => {
    const tracker = new SessionFeatureTracker();

    tracker.ingest({ type: "key-down", keycode: 30, timestamp: 1_000 });
    tracker.ingest({ type: "key-up", keycode: 30, timestamp: 1_080 });

    const afterIdleKeyDown = tracker.ingest({
      type: "key-down",
      keycode: 31,
      timestamp: 1_080 + DEFAULT_SESSION_IDLE_TIMEOUT_MS,
    });
    tracker.ingest({
      type: "key-up",
      keycode: 31,
      timestamp: 1_080 + DEFAULT_SESSION_IDLE_TIMEOUT_MS + 75,
    });
    const second = tracker.forceCloseCurrentSession();

    expect(afterIdleKeyDown.closedSession?.flightTimeMedianMs).toBeNull();
    expect(afterIdleKeyDown.currentSession?.flightTimeMedianMs).toBeNull();
    expect(second?.holdTimeMedianMs).toBe(75);

    const holdTracker = new SessionFeatureTracker();
    holdTracker.ingest({ type: "key-down", keycode: 40, timestamp: 1_000 });
    const afterIdleKeyUp = holdTracker.ingest({
      type: "key-up",
      keycode: 40,
      timestamp: 1_000 + DEFAULT_SESSION_IDLE_TIMEOUT_MS,
    });
    const keyUpOnlySession = holdTracker.forceCloseCurrentSession();

    expect(afterIdleKeyUp.closedSession?.holdTimeMedianMs).toBeNull();
    expect(keyUpOnlySession?.holdTimeMedianMs).toBeNull();
  });

  it("computes per-session aggregate typing and mouse features without storing raw coordinates", () => {
    const tracker = new SessionFeatureTracker();

    tracker.ingest({ type: "key-down", keycode: 30, timestamp: 0 });
    tracker.ingest({ type: "key-up", keycode: 30, timestamp: 100 });
    tracker.ingest({ type: "key-down", keycode: 14, timestamp: 200 });
    tracker.ingest({ type: "key-up", keycode: 14, timestamp: 260 });
    tracker.ingest({ type: "key-down", keycode: 31, timestamp: 2_800 });
    tracker.ingest({ type: "key-up", keycode: 31, timestamp: 2_880 });
    tracker.ingest({ type: "mouse-move", x: 0, y: 0, timestamp: 3_000 });
    tracker.ingest({ type: "mouse-move", x: 3, y: 4, timestamp: 4_000 });
    tracker.ingest({ type: "mouse-move", x: 6, y: 8, timestamp: 5_000 });
    tracker.ingest({ type: "mouse-down", button: 1, x: 6, y: 8, timestamp: 8_000 });

    const closed = tracker.forceCloseCurrentSession(9_000);

    expect(closed).toMatchObject<Partial<SessionFeatureRecord>>({
      startedAt: 0,
      endedAt: 9_000,
      durationMs: 9_000,
      keystrokeCount: 3,
      backspaceCount: 1,
      flightTimeMedianMs: 1_320,
      flightTimeIqrMs: 2_440,
      holdTimeMedianMs: 80,
      holdTimeIqrMs: 40,
      mouseSpeedMean: 5,
      mouseSpeedVariance: 0,
      mousePauseCount: 1,
      mouseMovementCount: 2,
    });
    expect(closed?.typingSpeedKeysPerMin).toBeCloseTo(20);
    expect(closed?.backspaceRatePer100).toBeCloseTo(33.333, 3);
    expect(closed?.pauseRatePer100).toBeCloseTo(33.333, 3);
    expect(collectObjectKeys(closed)).not.toEqual(
      expect.arrayContaining(["keycode", "button", "x", "y"]),
    );
  });

  it("computes click-to-click path efficiency and skips zero-movement reaches", () => {
    const tracker = new SessionFeatureTracker();

    tracker.ingest({ type: "mouse-down", button: 1, x: 0, y: 0, timestamp: 0 });
    tracker.ingest({ type: "mouse-move", x: 3, y: 0, timestamp: 500 });
    tracker.ingest({ type: "mouse-move", x: 3, y: 4, timestamp: 1_000 });
    tracker.ingest({ type: "mouse-down", button: 1, x: 6, y: 4, timestamp: 1_500 });
    tracker.ingest({ type: "mouse-down", button: 1, x: 6, y: 4, timestamp: 1_600 });
    tracker.ingest({ type: "mouse-move", x: 20, y: 20, timestamp: 2_000 });

    const closed = tracker.forceCloseCurrentSession(60_000);

    expect(closed?.mousePathEfficiencySamples).toHaveLength(1);
    expect(closed?.mousePathEfficiencySamples[0]).toBeCloseTo(Math.hypot(6, 4) / 10, 3);
    expect(closed?.pathEfficiency).toBeCloseTo(Math.hypot(6, 4) / 10, 3);
    expect(closed?.mouseClickCount).toBe(3);
    expect(closed?.clickRatePerMin).toBe(3);
    expect(collectObjectKeys(closed)).not.toEqual(expect.arrayContaining(["button", "x", "y"]));
  });

  it("averages only within-session mouse pause durations and excludes the idle boundary", () => {
    const tracker = new SessionFeatureTracker({
      idleTimeoutMs: 5_000,
      pauseThresholdMs: 1_000,
    });

    tracker.ingest({ type: "mouse-move", x: 0, y: 0, timestamp: 0 });
    tracker.ingest({ type: "mouse-move", x: 1, y: 0, timestamp: 1_500 });
    const afterIdle = tracker.ingest({ type: "mouse-move", x: 2, y: 0, timestamp: 6_500 });
    const secondSession = tracker.forceCloseCurrentSession();

    expect(afterIdle.closedSession?.mousePauseCount).toBe(1);
    expect(afterIdle.closedSession?.mousePauseDurationSamplesMs).toEqual([1_500]);
    expect(afterIdle.closedSession?.mousePauseDurationMeanMs).toBe(1_500);
    expect(secondSession?.mousePauseDurationMeanMs).toBeNull();
  });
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
