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
  it("does not render the save summary action on the dashboard page", () => {
    const markup = renderAppShellForTest({ currentView: "dashboard" });

    expect(markup).toContain("Dashboard");
    expect(markup).toContain("User view");
    expect(markup).toContain("Refresh saved data");
    expect(markup).not.toContain("Save today&#39;s summary");
    expect(markup).not.toContain("Save today's summary");
    expect(markup).not.toContain("data-flush-now");
  });

  it("only renders the flush action on the developer data page", () => {
    for (const currentView of ["dashboard", "history", "rules"] as const) {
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

  it("removes standalone current session, stored aggregate, caregiver, and inspect tabs from the user view", () => {
    const markup = renderAppShellForTest({ currentView: "dashboard" });

    expect(markup).toContain('data-view="dashboard"');
    expect(markup).toContain('data-view="history"');
    expect(markup).not.toContain('data-view="caregiver"');
    expect(markup).not.toContain('data-view="rules"');
    expect(markup).not.toContain('data-view="developer"');
    expect(markup).not.toContain("Inspect");
    expect(markup).not.toContain("Caregiver view");
    expect(markup).not.toContain('data-view="session"');
    expect(markup).not.toContain('data-view="stored"');
    expect(markup).not.toContain("Stored Aggregate");
  });

  it("renders the user dashboard without raw-content details", () => {
    const latestVector = {
      user_id: "usr_local_001",
      device_id: "dev_local_001",
      date: "2026-07-04",
      schema_version: "2026-07-04",
      feature_groups: {
        keystroke: {
          flight_time_median_ms: 115,
        },
        mouse: {
          click_rate_per_min: 2,
        },
        usage: {
          active_minutes: 183,
        },
        linguistic: {
          lexical_diversity: 0.62,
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

    expect(markup).toContain("Saved aggregate ready");
    expect(markup).toContain("Steadiness trends appear after enough personal baseline days");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("Routine shape");
    expect(markup).toContain("Data saved");
    expect(markup).toContain("Caregiver sharing");
    expect(markup).toContain("Current session");
    expect(markup).toContain("Live aggregate stats");
    expect(markup).toContain("Calibration progress");
    expect(markup).toContain("Baseline is collecting");
    expect(markup).toContain("Magic-link access");
    expect(markup).toContain("Caregivers open the hosted read-only website");
    expect(markup).toContain("Send email");
    expect(markup).toContain("data-send-caregiver-invite");
    expect(markup).toContain("Refresh");
    expect(markup).toContain("Stored daily vector");
    expect(markup).toContain("Vector metadata");
    expect(markup).toContain("keystroke");
    expect(markup).toContain("mouse");
    expect(markup).toContain("usage");
    expect(markup).toContain("linguistic");
    expect(markup).toContain("click_rate_per_min");
    expect(markup).toContain("raw-card-wide");
    expect(markup).not.toContain("Alert decision inputs");
    expect(markup).not.toContain("baseline_usable_days");
    expect(markup).not.toContain("h_composite");
    expect(markup).not.toContain("preview-metric-grid");
    expect(markup).not.toContain("feature_group_count");
    expect(markup).not.toContain("aggregate_field_count");
    expect(markup).not.toContain("History raw data");
    expect(markup).not.toContain("dashboard-history-panel");
    expect(markup).not.toContain("history-raw-scroll-compact");
    expect(markup).not.toContain("Raw history graphs");
    expect(markup).not.toContain("Behaviour chart");
    expect(markup).not.toContain("clampScore");
    expect(markup).not.toContain("Demo");
    expect(markup).not.toContain("demo");
    expect(markup).not.toContain("Synthetic");
    expect(markup).not.toContain("synthetic");
    expect(markup).not.toContain("keycode");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("raw_text");
    expect(markup).not.toContain("Manage sharing");
    expect(markup).not.toContain('data-view="caregiver"');
  });

  it("renders a fresh user dashboard without static history or baseline claims", () => {
    const markup = renderUserDashboardMarkup(undefined, {
      keystrokeCount: 0,
      flightTimeMedianMs: null,
      mouseMovementCount: 0,
      mouseSpeedMean: null,
      mousePauseCount: 0,
      clickRatePerMin: 0,
      updatedAt: null,
    });

    expect(markup).toContain("No saved data yet");
    expect(markup).toContain("New users start with no historical data");
    expect(markup).toContain("0 saved baseline days");
    expect(markup).toContain("There is no baseline or trend data for this user yet.");
    expect(markup).toContain("No saved daily summary yet");
    expect(markup).toContain("Waiting");
    expect(markup).not.toContain("Within usual range");
    expect(markup).not.toContain("21 usable baseline days complete");
    expect(markup).not.toContain("Composite steadiness over the last 60 days");
    expect(markup).not.toContain("Stored daily vector");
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
      userId: "usr_real_001",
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
