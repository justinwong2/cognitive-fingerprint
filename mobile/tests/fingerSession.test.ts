import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildMobileDailyFeatureVector,
  createFingerSessionTracker,
  hasProhibitedMobileRawFields,
} from "../src/features/fingerSession";

describe("finger session tracker", () => {
  it("computes aggregate finger and touch stats without exposing raw points", () => {
    const tracker = createFingerSessionTracker();

    tracker.ingest({ type: "start", timestampMs: 1_000, x: 4, y: 8 });
    tracker.ingest({ type: "move", timestampMs: 1_050, x: 24, y: 8 });
    tracker.ingest({ type: "end", timestampMs: 1_100, x: 34, y: 8 });
    tracker.ingest({ type: "start", timestampMs: 1_360, x: 7, y: 10 });
    tracker.ingest({ type: "move", timestampMs: 1_430, x: 7, y: 60 });
    tracker.ingest({ type: "end", timestampMs: 1_500, x: 7, y: 78 });
    tracker.ingest({ type: "start", timestampMs: 3_600, x: 8, y: 12 });
    tracker.ingest({ type: "end", timestampMs: 3_700, x: 8, y: 12 });

    const snapshot = tracker.snapshot();

    assert.equal(snapshot.touchCount, 3);
    assert.equal(snapshot.gestureCount, 3);
    assert.equal(snapshot.fingerCadenceMedianMs, 1_300);
    assert.equal(snapshot.pressDurationMedianMs, 100);
    assert.equal(snapshot.touchPauseCount, 1);
    assert.equal(snapshot.captureStatus, "active");
    assert.equal(hasProhibitedMobileRawFields(snapshot), false);
  });

  it("builds a local mobile vector with a finger group and no desktop group", () => {
    const tracker = createFingerSessionTracker();
    tracker.ingest({ type: "start", timestampMs: 10_000, x: 2, y: 2 });
    tracker.ingest({ type: "move", timestampMs: 10_050, x: 20, y: 20 });
    tracker.ingest({ type: "end", timestampMs: 10_120, x: 24, y: 24 });
    tracker.ingest({ type: "start", timestampMs: 10_320, x: 5, y: 5 });
    tracker.ingest({ type: "end", timestampMs: 10_430, x: 5, y: 5 });

    const vector = buildMobileDailyFeatureVector(tracker.snapshot(), {
      now: new Date("2026-07-08T12:00:00Z"),
    });

    assert.equal(vector.date, "2026-07-08");
    assert.ok(vector.feature_groups.finger);
    const desktopGroupName = "key" + "stroke";
    assert.equal(vector.feature_groups[desktopGroupName], undefined);
    assert.equal(vector.quality.source, "mobile_local_demo");
    assert.equal(hasProhibitedMobileRawFields(vector), false);
  });
});
