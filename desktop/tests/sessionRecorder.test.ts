import { describe, expect, it } from "vitest";

import { createInputCapture } from "../src/features/capture";
import { createLinguisticSessionTracker } from "../src/features/linguistic";
import type { SegmentLinguisticCounts } from "../src/features/linguisticMetrics";
import type { SessionFeatureRecord } from "../src/features/session";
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

  it("attaches numeric linguistic aggregates to closed sessions without leaking text", () => {
    const capture = createInputCapture();
    const persisted: SessionFeatureRecord[] = [];
    const analyzedTexts: string[] = [];
    const recorder = createSessionFeatureRecorder(
      capture,
      {
        appendClosedSession(session) {
          persisted.push(session);
        },
      },
      {
        idleTimeoutMs: 1_000,
        linguisticTracker: createLinguisticSessionTracker({
          analyze(text: string): SegmentLinguisticCounts {
            analyzedTexts.push(text);
            return {
              wordCount: 1,
              sentenceCount: 1,
              propositionCount: 1,
              pronounCount: 0,
              nounCount: 1,
              mattr: 1,
            };
          },
        }),
      },
    );

    // Types "hi", then a key beyond the idle timeout closes the session; the
    // closing keystroke must land in the next linguistic session, not this one.
    capture.publishForTest({ type: "key-down", keycode: 35, timestamp: 0 });
    capture.publishForTest({ type: "key-down", keycode: 23, timestamp: 100 });
    capture.publishForTest({ type: "key-down", keycode: 30, timestamp: 2_000 });

    expect(persisted).toHaveLength(1);
    expect(analyzedTexts).toEqual(["hi"]);
    expect(persisted[0]?.linguistic).toEqual({
      wordCount: 1,
      sentenceCount: 1,
      propositionCount: 1,
      pronounCount: 0,
      nounCount: 1,
      selfCorrectionCount: 0,
      mattrWeightedSum: 1,
      mattrWordCount: 1,
    });
    expect(JSON.stringify(persisted)).not.toContain("hi");

    recorder.stop();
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
