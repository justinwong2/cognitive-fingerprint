import { describe, expect, it } from "vitest";

import {
  renderDailyFeatureMarkup,
  renderLiveStatsMarkup,
  renderUserDashboardMarkup,
} from "../src/renderer/app";
import { buildDailyFeatureVectorFromSessions } from "../src/sync/dayStore";

describe("daily feature dashboard rendering", () => {
  it("renders a user-facing behavior dashboard with plain-language charts", () => {
    const markup = renderUserDashboardMarkup(
      undefined,
      {
        keystrokeCount: 7,
        flightTimeMedianMs: 115,
        mouseMovementCount: 12,
        mouseSpeedMean: 42,
        mousePauseCount: 2,
        clickRatePerMin: 1.5,
        updatedAt: 1_788_477_600_000,
      },
      "Hsuen",
    );

    expect(markup).toContain("Hi Hsuen");
    expect(markup).toContain("Behaviour chart");
    expect(markup).toContain("Today's steadiness signals");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("Routine shape");
    expect(markup).not.toContain("keycode");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("raw_text");
  });

  it("renders saved daily flight median and click rate in the user dashboard", () => {
    const vector = buildDailyFeatureVectorFromSessions({
      localDate: "2026-07-04",
      deviceId: "dev_real_001",
      sessions: [
        {
          sessionId: "session-1",
          startedAt: 0,
          endedAt: 60_000,
          durationMs: 60_000,
          keystrokeCount: 3,
          backspaceCount: 0,
          pauseCount: 0,
          flightTimeSamplesMs: [120, 180],
          holdTimeSamplesMs: [70, 90],
          flightTimeMedianMs: 150,
          flightTimeIqrMs: 60,
          holdTimeMedianMs: 80,
          holdTimeIqrMs: 20,
          typingSpeedKeysPerMin: 3,
          backspaceRatePer100: 0,
          pauseRatePer100: 0,
          mouseSpeedSamples: [10, 20],
          mouseSpeedMean: 15,
          mouseSpeedStdDev: 5,
          mousePauseCount: 0,
          mouseMovementCount: 2,
          mousePauseDurationSamplesMs: [],
          mousePauseDurationMeanMs: null,
          mousePathEfficiencySamples: [0.75],
          pathEfficiency: 0.75,
          mouseClickCount: 2,
          clickRatePerMin: 2,
        },
      ],
    });

    const markup = renderUserDashboardMarkup(vector, {
      keystrokeCount: 0,
      flightTimeMedianMs: null,
      mouseMovementCount: 0,
      mouseSpeedMean: null,
      mousePauseCount: 0,
      clickRatePerMin: 0,
      updatedAt: null,
    });

    expect(markup).toContain("Flight median");
    expect(markup).toContain("150 ms");
    expect(markup).toContain("Click rate");
    expect(markup).toContain("2 /min");
  });

  it("renders stored aggregate numbers for the latest captured daily vector", () => {
    const vector = buildDailyFeatureVectorFromSessions({
      localDate: "2026-07-04",
      deviceId: "dev_real_001",
      sessions: [
        {
          sessionId: "session-1",
          startedAt: 0,
          endedAt: 60_000,
          durationMs: 60_000,
          keystrokeCount: 3,
          backspaceCount: 1,
          pauseCount: 1,
          flightTimeSamplesMs: [120, 180],
          holdTimeSamplesMs: [70, 90],
          flightTimeMedianMs: 150,
          flightTimeIqrMs: 60,
          holdTimeMedianMs: 80,
          holdTimeIqrMs: 20,
          typingSpeedKeysPerMin: 3,
          backspaceRatePer100: 33.333,
          pauseRatePer100: 33.333,
          mouseSpeedSamples: [10, 20],
          mouseSpeedMean: 15,
          mouseSpeedStdDev: 5,
          mousePauseCount: 1,
          mouseMovementCount: 4,
          mousePauseDurationSamplesMs: [1_200],
          mousePauseDurationMeanMs: 1_200,
          mousePathEfficiencySamples: [0.75],
          pathEfficiency: 0.75,
          mouseClickCount: 2,
          clickRatePerMin: 2,
        },
      ],
    });

    const markup = renderDailyFeatureMarkup(vector);

    expect(markup).toContain("2026-07-04");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("3");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("15");
    expect(markup).toContain("Path efficiency");
    expect(markup).toContain("0.8");
    expect(markup).toContain("Pause count");
    expect(markup).toContain("Pause duration");
    expect(markup).toContain("Click rate");
    expect(markup).toContain("Routine shape");
    expect(markup).toContain("1");
    expect(markup).not.toContain("raw_text");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("key_sequence");
  });

  it("renders live aggregate stats without raw input details", () => {
    const markup = renderLiveStatsMarkup({
      keystrokeCount: 7,
      flightTimeMedianMs: 115,
      mouseMovementCount: 12,
      mouseSpeedMean: 42,
      mousePauseCount: 2,
      clickRatePerMin: 1.5,
      updatedAt: 1_788_477_600_000,
    });

    expect(markup).toContain("Live local stats");
    expect(markup).toContain("Keystrokes");
    expect(markup).toContain("7");
    expect(markup).toContain("Flight median");
    expect(markup).toContain("115 ms");
    expect(markup).toContain("Mouse moves");
    expect(markup).toContain("12");
    expect(markup).toContain("Mouse speed");
    expect(markup).toContain("42 px/s");
    expect(markup).toContain("Mouse pauses");
    expect(markup).toContain("Click rate");
    expect(markup).toContain("1.5 /min");
    expect(markup).not.toContain("keycode");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("raw_text");
  });
});
