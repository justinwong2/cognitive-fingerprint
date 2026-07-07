import { describe, expect, it } from "vitest";

import type { CapturedInputEvent } from "../src/features/capture";
import { classifyKeyEvent } from "../src/features/keycodeText";
import { createLinguisticSessionTracker } from "../src/features/linguistic";
import type { SegmentLinguisticCounts } from "../src/features/linguisticMetrics";

describe("linguistic session tracker", () => {
  it("analyzes the reconstructed segment text when a mouse click ends it", () => {
    const { analyzer, analyzedTexts } = createFakeAnalyzer();
    const tracker = createLinguisticSessionTracker(analyzer);

    ingestTypedText(tracker, "Hi there.");
    tracker.ingest({ type: "mouse-down", button: 1, x: 5, y: 5, timestamp: 100 });

    expect(analyzedTexts).toEqual(["Hi there."]);
  });

  it("ends segments on enter and on chorded shortcuts without inserting characters", () => {
    const { analyzer, analyzedTexts } = createFakeAnalyzer();
    const tracker = createLinguisticSessionTracker(analyzer);

    ingestTypedText(tracker, "first line");
    tracker.ingest(keyDown(28));
    ingestTypedText(tracker, "second");
    tracker.ingest(keyDown(47, { ctrlKey: true }));

    expect(analyzedTexts).toEqual(["first line", "second"]);
  });

  it("pools segment counts into session stats and resets on close", () => {
    const { analyzer } = createFakeAnalyzer();
    const tracker = createLinguisticSessionTracker(analyzer);

    ingestTypedText(tracker, "one two three");
    tracker.ingest(keyDown(28));
    ingestTypedText(tracker, "four five");

    const stats = tracker.closeSession();

    expect(stats).toEqual({
      wordCount: 5,
      sentenceCount: 2,
      propositionCount: 5,
      pronounCount: 0,
      nounCount: 5,
      selfCorrectionCount: 0,
      mattrWeightedSum: 0.5 * 3 + 0.5 * 2,
      mattrWordCount: 5,
    });
    expect(tracker.closeSession()).toBeUndefined();
  });

  it("carries self-correction episodes from the buffer into session stats", () => {
    const { analyzer, analyzedTexts } = createFakeAnalyzer();
    const tracker = createLinguisticSessionTracker(analyzer);

    ingestTypedText(tracker, "the cat ");
    for (let index = 0; index < 4; index += 1) {
      tracker.ingest(keyDown(14));
    }
    ingestTypedText(tracker, "dog ");

    const stats = tracker.closeSession();

    expect(analyzedTexts).toEqual(["the dog "]);
    expect(stats?.selfCorrectionCount).toBe(1);
  });

  it("returns undefined for sessions without analyzable text", () => {
    const { analyzer, analyzedTexts } = createFakeAnalyzer();
    const tracker = createLinguisticSessionTracker(analyzer);

    tracker.ingest({ type: "mouse-move", x: 1, y: 2, timestamp: 10 });
    tracker.ingest(keyDown(42));
    tracker.ingest({ type: "key-up", keycode: 42, timestamp: 30 });

    expect(tracker.closeSession()).toBeUndefined();
    expect(analyzedTexts).toEqual([]);
  });
});

function createFakeAnalyzer(): {
  analyzer: { analyze: (text: string) => SegmentLinguisticCounts };
  analyzedTexts: string[];
} {
  const analyzedTexts: string[] = [];

  return {
    analyzedTexts,
    analyzer: {
      analyze(text: string): SegmentLinguisticCounts {
        analyzedTexts.push(text);
        const wordCount = text.split(/\s+/).filter((word) => word.length > 0).length;
        return {
          wordCount,
          sentenceCount: wordCount > 0 ? 1 : 0,
          propositionCount: wordCount,
          pronounCount: 0,
          nounCount: wordCount,
          mattr: wordCount > 0 ? 0.5 : null,
        };
      },
    },
  };
}

function keyDown(
  keycode: number,
  modifiers: { shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean } = {},
): CapturedInputEvent {
  return { type: "key-down", keycode, timestamp: 0, ...modifiers };
}

function ingestTypedText(
  tracker: ReturnType<typeof createLinguisticSessionTracker>,
  text: string,
): void {
  for (const char of text) {
    const mapping = keycodeForChar(char);
    tracker.ingest(keyDown(mapping.keycode, { shiftKey: mapping.shiftKey }));
  }
}

// Derives char -> keycode from the real classifier so tests type through the
// same mapping the production path uses.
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
