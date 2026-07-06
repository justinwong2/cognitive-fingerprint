import { describe, expect, it } from "vitest";

import { createInputCapture } from "../src/features/capture";
import { createSessionFeatureRecorder } from "../src/sync/sessionRecorder";

describe("session feature recorder", () => {
  it("persists aggregate closed sessions from the capture stream", () => {
    const capture = createInputCapture();
    const persisted: unknown[] = [];
    const recorder = createSessionFeatureRecorder(
      capture,
      {
        appendClosedSession(session) {
          persisted.push(session);
        },
      },
      { idleTimeoutMs: 1_000 },
    );

    capture.publishForTest({ type: "key-down", keycode: 30, timestamp: 0 });
    capture.publishForTest({ type: "key-up", keycode: 30, timestamp: 100 });
    capture.publishForTest({ type: "key-down", keycode: 31, timestamp: 1_100 });

    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      startedAt: 0,
      endedAt: 100,
      keystrokeCount: 1,
      holdTimeSamplesMs: [100],
      holdTimeMedianMs: 100,
    });
    expect(collectObjectKeys(persisted)).not.toEqual(
      expect.arrayContaining(["keycode", "button", "x", "y"]),
    );

    recorder.stop();
    capture.publishForTest({ type: "key-down", keycode: 32, timestamp: 2_200 });
    expect(persisted).toHaveLength(1);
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
