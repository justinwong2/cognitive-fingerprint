import { describe, expect, it } from "vitest";

import {
  createInputCapture,
  createLiveStatsBroadcaster,
  type CapturedInputEvent,
} from "../src/features/capture";

describe("live stats broadcaster", () => {
  it("publishes aggregate stats without exposing raw keycodes or coordinates", () => {
    const capture = createInputCapture();
    const sentStats: unknown[] = [];
    const broadcaster = createLiveStatsBroadcaster(capture, (stats) => {
      sentStats.push(stats);
    });

    capture.publishForTest({ type: "key-up", keycode: 30, timestamp: 1000 });
    capture.publishForTest({ type: "key-down", keycode: 31, timestamp: 1120 });
    capture.publishForTest({ type: "mouse-move", x: 10, y: 20, timestamp: 1130 });

    expect(sentStats).toEqual([
      {
        keystrokeCount: 0,
        flightTimeMedianMs: null,
        mouseMovementCount: 0,
        mouseSpeedMean: null,
        mousePauseCount: 0,
        clickRatePerMin: 0,
        updatedAt: 1000,
        captureStatus: "starting",
      },
      {
        keystrokeCount: 1,
        flightTimeMedianMs: 120,
        mouseMovementCount: 0,
        mouseSpeedMean: null,
        mousePauseCount: 0,
        clickRatePerMin: 0,
        updatedAt: 1120,
        captureStatus: "starting",
      },
      {
        keystrokeCount: 1,
        flightTimeMedianMs: 120,
        mouseMovementCount: 0,
        mouseSpeedMean: null,
        mousePauseCount: 0,
        clickRatePerMin: 0,
        updatedAt: 1130,
        captureStatus: "starting",
      },
    ]);
    expect(collectObjectKeys(sentStats)).not.toEqual(expect.arrayContaining(["keycode", "x", "y"]));

    broadcaster.stop();
    capture.publishForTest({
      type: "key-down",
      keycode: 32,
      timestamp: 1300,
    } satisfies CapturedInputEvent);

    expect(sentStats).toHaveLength(3);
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
