import { describe, expect, it } from "vitest";

import {
  createInputCapture,
  LiveInputStatsTracker,
  type CapturedInputEvent,
  type NativeInputHook,
  type NativeInputHookEvent,
} from "../src/features/capture";

class FakeNativeInputHook implements NativeInputHook {
  readonly listeners = new Map<NativeInputHookEvent, Array<(event: unknown) => void>>();
  started = false;
  stopped = false;

  on(event: NativeInputHookEvent, listener: (event: unknown) => void): this {
    const listeners = this.listeners.get(event) ?? [];
    listeners.push(listener);
    this.listeners.set(event, listeners);
    return this;
  }

  off(event: NativeInputHookEvent, listener: (event: unknown) => void): this {
    this.listeners.set(
      event,
      (this.listeners.get(event) ?? []).filter((candidate) => candidate !== listener),
    );
    return this;
  }

  start(): void {
    this.started = true;
  }

  stop(): void {
    this.stopped = true;
  }

  emit(event: NativeInputHookEvent, payload: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(payload);
    }
  }
}

describe("input capture", () => {
  it("normalizes keyboard and mouse events into a transient typed stream", async () => {
    const hook = new FakeNativeInputHook();
    const timestamps = [1000, 1015, 1030, 1045, 1060];
    const capture = createInputCapture({
      hook,
      now: () => timestamps.shift() ?? 2000,
    });
    const events: CapturedInputEvent[] = [];

    const unsubscribe = capture.subscribe((event) => {
      events.push(event);
    });

    await capture.start();
    hook.emit("keydown", { keycode: 30, x: 111, y: 222, text: "a", shiftKey: true });
    hook.emit("keyup", { keycode: 30 });
    hook.emit("mousemove", { x: 12, y: 34, keycode: 30 });
    hook.emit("mousedown", { button: 1, x: 12, y: 34 });
    hook.emit("mouseup", { button: 1, x: 13, y: 35 });
    unsubscribe();
    capture.stop();

    expect(hook.started).toBe(true);
    expect(hook.stopped).toBe(true);
    expect(events).toEqual([
      {
        type: "key-down",
        keycode: 30,
        timestamp: 1000,
        shiftKey: true,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
      },
      { type: "key-up", keycode: 30, timestamp: 1015 },
      { type: "mouse-move", x: 12, y: 34, timestamp: 1030 },
      { type: "mouse-down", button: 1, x: 12, y: 34, timestamp: 1045 },
      { type: "mouse-up", button: 1, x: 13, y: 35, timestamp: 1060 },
    ]);
    expect(JSON.stringify(events)).not.toContain("text");
  });

  it("computes keystroke count and release-to-press flight-time median", () => {
    const tracker = new LiveInputStatsTracker();

    expect(tracker.getSnapshot()).toEqual({
      keystrokeCount: 0,
      flightTimeMedianMs: null,
      mouseMovementCount: 0,
      mouseSpeedMean: null,
      mousePauseCount: 0,
      clickRatePerMin: 0,
      updatedAt: null,
    });

    tracker.ingest({ type: "key-up", keycode: 30, timestamp: 1000 });
    tracker.ingest({ type: "key-down", keycode: 31, timestamp: 1130 });
    tracker.ingest({ type: "key-up", keycode: 31, timestamp: 1190 });
    tracker.ingest({ type: "key-down", keycode: 32, timestamp: 1290 });

    expect(tracker.getSnapshot()).toEqual({
      keystrokeCount: 2,
      flightTimeMedianMs: 115,
      mouseMovementCount: 0,
      mouseSpeedMean: null,
      mousePauseCount: 0,
      clickRatePerMin: 0,
      updatedAt: 1290,
    });
  });

  it("computes live mouse movement stats from aggregate session data", () => {
    const tracker = new LiveInputStatsTracker({ pauseThresholdMs: 1_000 });

    expect(tracker.ingest({ type: "mouse-move", x: 0, y: 0, timestamp: 1_000 })).toMatchObject({
      mouseMovementCount: 0,
      mouseSpeedMean: null,
      mousePauseCount: 0,
      clickRatePerMin: 0,
      updatedAt: 1_000,
    });
    tracker.ingest({ type: "mouse-move", x: 3, y: 4, timestamp: 2_000 });
    const stats = tracker.ingest({ type: "mouse-down", button: 1, x: 6, y: 8, timestamp: 4_000 });

    expect(stats).toMatchObject({
      keystrokeCount: 0,
      flightTimeMedianMs: null,
      mouseMovementCount: 2,
      mousePauseCount: 1,
      clickRatePerMin: 20,
      updatedAt: 4_000,
    });
    expect(stats?.mouseSpeedMean).toBeCloseTo(3.75);
    expect(collectObjectKeys(stats)).not.toEqual(expect.arrayContaining(["button", "x", "y"]));
  });

  it("resets live timing stats when a new session starts after the idle timeout", () => {
    const tracker = new LiveInputStatsTracker();

    tracker.ingest({ type: "key-down", keycode: 30, timestamp: 1_000 });
    tracker.ingest({ type: "key-up", keycode: 30, timestamp: 1_080 });
    const afterIdle = tracker.ingest({
      type: "key-down",
      keycode: 31,
      timestamp: 301_080,
    });

    expect(afterIdle).toEqual({
      keystrokeCount: 1,
      flightTimeMedianMs: null,
      mouseMovementCount: 0,
      mouseSpeedMean: null,
      mousePauseCount: 0,
      clickRatePerMin: 0,
      updatedAt: 301_080,
    });
  });

  it("resets live timing stats when the open session is force-closed", () => {
    const tracker = new LiveInputStatsTracker();

    tracker.ingest({ type: "key-down", keycode: 30, timestamp: 1_000 });
    tracker.ingest({ type: "key-up", keycode: 30, timestamp: 1_080 });

    expect(tracker.forceCloseCurrentSession()).toEqual({
      keystrokeCount: 0,
      flightTimeMedianMs: null,
      mouseMovementCount: 0,
      mouseSpeedMean: null,
      mousePauseCount: 0,
      clickRatePerMin: 0,
      updatedAt: null,
    });

    tracker.ingest({ type: "key-down", keycode: 31, timestamp: 1_200 });

    expect(tracker.getSnapshot()).toEqual({
      keystrokeCount: 1,
      flightTimeMedianMs: null,
      mouseMovementCount: 0,
      mouseSpeedMean: null,
      mousePauseCount: 0,
      clickRatePerMin: 0,
      updatedAt: 1_200,
    });
  });

  it("uses native event timestamps when the hook provides them", async () => {
    const hook = new FakeNativeInputHook();
    const wallClockTimestamp = new Date("2026-07-05T10:00:00.000Z").getTime();
    const capture = createInputCapture({
      hook,
      now: () => wallClockTimestamp,
    });
    const events: CapturedInputEvent[] = [];

    capture.subscribe((event) => {
      events.push(event);
    });

    await capture.start();
    hook.emit("keydown", { keycode: 30, time: wallClockTimestamp });

    expect(events).toEqual([
      {
        type: "key-down",
        keycode: 30,
        timestamp: wallClockTimestamp,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
      },
    ]);
  });

  it("maps native monotonic timestamps onto wall-clock time", async () => {
    const hook = new FakeNativeInputHook();
    const wallClockTimestamp = new Date("2026-07-05T10:00:00.000Z").getTime();
    const capture = createInputCapture({
      hook,
      now: () => wallClockTimestamp,
    });
    const events: CapturedInputEvent[] = [];

    capture.subscribe((event) => {
      events.push(event);
    });

    await capture.start();
    hook.emit("keydown", { keycode: 30, time: 20_200_000 });
    hook.emit("keyup", { keycode: 30, time: 20_200_125 });

    expect(events).toEqual([
      {
        type: "key-down",
        keycode: 30,
        timestamp: wallClockTimestamp,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
      },
      { type: "key-up", keycode: 30, timestamp: wallClockTimestamp + 125 },
    ]);
  });

  it("detaches native listeners when startup fails before the hook is marked started", async () => {
    const hook = new FakeNativeInputHook();
    hook.start = () => {
      throw new Error("native hook unavailable");
    };
    const capture = createInputCapture({ hook });

    await expect(capture.start()).rejects.toThrow("native hook unavailable");
    expect([...hook.listeners.values()].flat()).toHaveLength(5);

    capture.stop();

    expect([...hook.listeners.values()].flat()).toHaveLength(0);
    expect(hook.stopped).toBe(false);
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
