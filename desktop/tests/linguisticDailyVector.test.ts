// Acceptance test for Milestone 6 §4.1: live typing produces a non-null
// linguistic feature group in the daily vector via the real capture -> session
// -> rollup pipeline, without the demo running and without any raw text
// escaping into persisted or uploadable payloads.

import { describe, expect, it } from "vitest";

import { createInputCapture } from "../src/features/capture";
import { classifyKeyEvent } from "../src/features/keycodeText";
import { createLinguisticSessionTracker } from "../src/features/linguistic";
import { createWinkLinguisticAnalyzer } from "../src/features/linguisticMetrics";
import type { SessionFeatureRecord } from "../src/features/session";
import { hasProhibitedRawFields } from "../src/sync/dailyFeatureClient";
import { buildDailyFeatureVectorFromSessions } from "../src/sync/dayStore";
import { createSessionFeatureRecorder } from "../src/sync/sessionRecorder";

const TYPED_SENTENCES = "I walked to the park today. The weather was lovely and calm.";

describe("linguistic daily vector integration", () => {
  it("rolls live typing into a populated linguistic feature group", async () => {
    const capture = createInputCapture();
    const persisted: SessionFeatureRecord[] = [];
    const recorder = createSessionFeatureRecorder(
      capture,
      {
        appendClosedSession(session) {
          persisted.push(session);
        },
      },
      { linguisticTracker: createLinguisticSessionTracker(createWinkLinguisticAnalyzer()) },
    );

    typeTextThroughCapture(capture, TYPED_SENTENCES);
    await recorder.forceCloseCurrentSession();
    recorder.stop();

    expect(persisted).toHaveLength(1);
    const vector = buildDailyFeatureVectorFromSessions({
      userId: "usr_real_001",
      localDate: "2026-07-07",
      deviceId: "dev_test_001",
      sessions: persisted,
    });

    const linguistic = vector.feature_groups.linguistic;
    expect(linguistic).toBeDefined();
    expect(Object.keys(linguistic ?? {}).sort()).toEqual([
      "idea_density_per_10_words",
      "mattr",
      "mean_sentence_length_words",
      "pronoun_noun_ratio",
      "self_correction_rate_per_100_words",
    ]);
    expect(linguistic?.idea_density_per_10_words).toBeGreaterThan(0);
    expect(linguistic?.mattr).toBeGreaterThan(0);
    expect(linguistic?.mattr).toBeLessThanOrEqual(1);
    expect(linguistic?.pronoun_noun_ratio).toBeGreaterThan(0);
    expect(linguistic?.mean_sentence_length_words).toBe(6);
    expect(linguistic?.self_correction_rate_per_100_words).toBe(0);

    // Privacy invariants: only numbers leave the buffer; no typed text may
    // appear anywhere in the persisted sessions or the upload payload.
    expect(hasProhibitedRawFields(vector)).toBe(false);
    for (const payload of [JSON.stringify(persisted), JSON.stringify(vector)]) {
      expect(payload).not.toContain("park");
      expect(payload).not.toContain("weather");
    }
  });

  it("omits the linguistic group for days without typed words", async () => {
    const capture = createInputCapture();
    const persisted: SessionFeatureRecord[] = [];
    const recorder = createSessionFeatureRecorder(
      capture,
      {
        appendClosedSession(session) {
          persisted.push(session);
        },
      },
      { linguisticTracker: createLinguisticSessionTracker(createWinkLinguisticAnalyzer()) },
    );

    capture.publishForTest({ type: "mouse-move", x: 1, y: 1, timestamp: 0 });
    capture.publishForTest({ type: "mouse-move", x: 9, y: 9, timestamp: 200 });
    await recorder.forceCloseCurrentSession();
    recorder.stop();

    const vector = buildDailyFeatureVectorFromSessions({
      userId: "usr_real_001",
      localDate: "2026-07-07",
      deviceId: "dev_test_001",
      sessions: persisted,
    });

    expect(vector.feature_groups).not.toHaveProperty("linguistic");
  });
});

function typeTextThroughCapture(
  capture: ReturnType<typeof createInputCapture>,
  text: string,
): void {
  let timestamp = 1_000;
  for (const char of text) {
    const mapping = keycodeForChar(char);
    capture.publishForTest({
      type: "key-down",
      keycode: mapping.keycode,
      timestamp,
      shiftKey: mapping.shiftKey,
    });
    capture.publishForTest({ type: "key-up", keycode: mapping.keycode, timestamp: timestamp + 60 });
    timestamp += 140;
  }
}

const REVERSE_KEYCODES = buildReverseKeycodeTable();

function keycodeForChar(char: string): { keycode: number; shiftKey: boolean } {
  const mapping = REVERSE_KEYCODES.get(char);
  if (!mapping) {
    throw new Error(`No keycode mapping for character: ${JSON.stringify(char)}`);
  }
  return mapping;
}

function buildReverseKeycodeTable(): Map<string, { keycode: number; shiftKey: boolean }> {
  const table = new Map<string, { keycode: number; shiftKey: boolean }>();
  for (let keycode = 1; keycode <= 128; keycode += 1) {
    for (const shiftKey of [false, true]) {
      const action = classifyKeyEvent(keycode, { shiftKey });
      if (action.kind === "char" && !table.has(action.char)) {
        table.set(action.char, { keycode, shiftKey });
      }
    }
  }
  return table;
}
