import { describe, expect, it } from "vitest";

import {
  renderAppShellForTest,
  renderDailyFeatureMarkup,
  renderDetectionRulesView,
  renderLiveStatsMarkup,
  renderUserDashboardMarkup,
} from "../src/renderer/app";
import { buildDailyFeatureVectorFromSessions } from "../src/sync/dayStore";

describe("daily feature dashboard rendering", () => {
  it("does not render daily feature controls on the current session page", () => {
    const markup = renderAppShellForTest({ currentView: "session" });

    expect(markup).toContain("Current session");
    expect(markup).not.toContain("data-flush-now");
    expect(markup).not.toContain("Refresh saved data");
    expect(markup).not.toContain("Showing current session");
  });

  it("does not render the save summary action on the dashboard page", () => {
    const markup = renderAppShellForTest({ currentView: "dashboard" });

    expect(markup).toContain("Dashboard");
    expect(markup).toContain("Refresh saved data");
    expect(markup).not.toContain("Save today&#39;s summary");
    expect(markup).not.toContain("Save today's summary");
    expect(markup).not.toContain("data-flush-now");
  });

  it("does not render the save summary action on the stored aggregate page", () => {
    const markup = renderAppShellForTest({ currentView: "stored" });

    expect(markup).toContain("Stored Aggregate");
    expect(markup).toContain("Refresh saved data");
    expect(markup).not.toContain("Save today&#39;s summary");
    expect(markup).not.toContain("Save today's summary");
    expect(markup).not.toContain("data-flush-now");
  });

  it("only renders the flush action on the developer data page", () => {
    for (const currentView of ["dashboard", "stored", "history", "rules"] as const) {
      const markup = renderAppShellForTest({ currentView });

      expect(markup).not.toContain("Save today&#39;s summary");
      expect(markup).not.toContain("Save today's summary");
      expect(markup).not.toContain("data-flush-now");
      expect(markup).not.toContain("Flush now");
    }

    const developerMarkup = renderAppShellForTest({ currentView: "developer" });

    expect(developerMarkup).toContain("Flush now");
    expect(developerMarkup).toContain("data-flush-now");
  });

  it("renders a raw aggregate dashboard without derived UI values", () => {
    const latestVector = {
      user_id: "usr_local_001",
      device_id: "dev_local_001",
      date: "2026-07-04",
      schema_version: "2026-07-04",
      feature_groups: {
        mouse: {
          click_rate_per_min: 2,
        },
      },
      quality: {
        usable_day: true,
        session_count: 1,
        source: "captured_local",
      },
    };

    const markup = renderUserDashboardMarkup(
      latestVector,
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
    expect(markup).toContain("dashboard-stack-compact");
    expect(markup).toContain("Latest Session Stored Aggregate");
    expect(markup).toContain("Current session");
    expect(markup).toContain("Live aggregate stats");
    expect(markup).toContain("Alert decision inputs");
    expect(markup).toContain("baseline_usable_days");
    expect(markup).toContain("h_composite");
    expect(markup).toContain("preview-metric-grid");
    expect(markup).toContain("feature_group_count");
    expect(markup).toContain("aggregate_field_count");
    expect(markup).not.toContain("History raw data");
    expect(markup).not.toContain("dashboard-history-panel");
    expect(markup).not.toContain("history-raw-scroll-compact");
    expect(markup).not.toContain("Raw history graphs");
    expect(markup).not.toContain("Raw fields from latest saved vector");
    expect(markup).not.toContain("Vector metadata");
    expect(markup).not.toContain("raw-card-wide");
    expect(markup).not.toContain("Behaviour chart");
    expect(markup).not.toContain("clampScore");
    expect(markup).not.toContain("Demo");
    expect(markup).not.toContain("demo");
    expect(markup).not.toContain("Synthetic");
    expect(markup).not.toContain("synthetic");
    expect(markup).not.toContain("keycode");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("raw_text");
  });

  it("renders configured detection and alert rules", () => {
    const shell = renderAppShellForTest({ currentView: "rules" });
    const markup = renderDetectionRulesView();

    expect(shell).toContain("Detection rules");
    expect(shell).toContain('data-view="rules"');
    expect(markup).toContain("Benchmark and alert rules");
    expect(markup).toContain("api/config/detection.yaml");
    expect(markup).toContain("api/app/notifications/alerting.py");
    expect(markup).toContain("baseline_usable_days");
    expect(markup).toContain("21");
    expect(markup).toContain("h_feature");
    expect(markup).toContain("85");
    expect(markup).toContain("h_composite");
    expect(markup).toContain("250");
    expect(markup).toContain("tier2_min_groups");
    expect(markup).toContain("usage");
    expect(markup).toContain("Visible in score, not Tier 2 confirmation alone");
    expect(markup).toContain("flight_time_median_ms");
    expect(markup).toContain("higher_worse");
    expect(markup).toContain("Caregiver alert is scheduled only for Tier 2");
    expect(markup).not.toContain("raw_text");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("key_sequence");
  });

  it("renders all stored aggregate fields for the latest captured daily vector", () => {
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
    expect(markup).toContain("user_id");
    expect(markup).toContain("device_id");
    expect(markup).toContain("schema_version");
    expect(markup).toContain("usable_day");
    expect(markup).toContain("session_count");
    expect(markup).toContain("source");
    expect(markup).toContain("keystroke");
    expect(markup).toContain("flight_time_median_ms");
    expect(markup).toContain("flight_time_iqr_ms");
    expect(markup).toContain("hold_time_median_ms");
    expect(markup).toContain("typing_speed_keys_per_min");
    expect(markup).toContain("backspace_rate_per_100_keys");
    expect(markup).toContain("pause_rate_per_100_keys");
    expect(markup).toContain("mouse");
    expect(markup).toContain("movement_speed_mean");
    expect(markup).toContain("movement_speed_variability");
    expect(markup).toContain("path_efficiency");
    expect(markup).toContain("pause_count");
    expect(markup).toContain("pause_duration_mean_ms");
    expect(markup).toContain("click_rate_per_min");
    expect(markup).toContain("movement_count");
    expect(markup).toContain("usage");
    expect(markup).toContain("active_minutes");
    expect(markup).toContain("session_length_mean_minutes");
    expect(markup).toContain("routine_variability");
    expect(markup).not.toContain("raw_text");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("key_sequence");
  });

  it("marks stored aggregate values with real CUSUM alert proximity classes", () => {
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

    const markup = renderDailyFeatureMarkup(vector, {
      user_id: "usr_demo_001",
      status: "ready",
      detector: "drift-detector-v1",
      observed_on: "2026-07-04",
      tier: "tier_1",
      composite_z: 1.2,
      composite_cusum_level: 120,
      composite_cusum_threshold: 250,
      feature_cusum_threshold: 100,
      per_feature_cusum_levels: {
        "keystroke.flight_time_median_ms": 72,
        "mouse.click_rate_per_min": 95,
      },
      feature_group_drift_status: {
        keystroke: false,
        mouse: true,
      },
      drifting_feature_groups: ["mouse"],
      baseline_usable_days: 21,
      usable_days_observed: 22,
      missing_metrics: [],
    });

    expect(markup).toContain("Detection status");
    expect(markup).toContain("ready tier_1");
    expect(markup).toContain("metric-risk-warning");
    expect(markup).toContain("metric-risk-danger");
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

    expect(markup).toContain("Live aggregate stats");
    expect(markup).toContain("keystrokeCount");
    expect(markup).toContain("7");
    expect(markup).toContain("flightTimeMedianMs");
    expect(markup).toContain("115 ms");
    expect(markup).toContain("mouseMovementCount");
    expect(markup).toContain("12");
    expect(markup).toContain("mouseSpeedMean");
    expect(markup).toContain("42 px/s");
    expect(markup).toContain("mousePauseCount");
    expect(markup).toContain("clickRatePerMin");
    expect(markup).toContain("1.5 /min");
    expect(markup).not.toContain("keycode");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("raw_text");
  });
});
