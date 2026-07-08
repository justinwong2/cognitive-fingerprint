import { describe, expect, it } from "vitest";

import {
  renderAppShellForTest,
  renderDailyFeatureMarkup,
  renderDetectionOverview,
  renderDetectionRulesView,
  renderLiveStatsMarkup,
  renderUserDashboardMarkup,
} from "../src/renderer/app";
import { buildDailyFeatureVectorFromSessions } from "../src/sync/dayStore";

describe("daily feature dashboard rendering", () => {
  it("does not render the save summary action on the dashboard page", () => {
    const markup = renderAppShellForTest({ currentView: "dashboard" });

    expect(markup).toContain("Dashboard");
    expect(markup).toContain("Refresh saved data");
    expect(markup).not.toContain("Save today&#39;s summary");
    expect(markup).not.toContain("Save today's summary");
    expect(markup).not.toContain("data-flush-now");
  });

  it("does not render the developer-only flush action", () => {
    for (const currentView of ["dashboard", "history", "rules"] as const) {
      const markup = renderAppShellForTest({ currentView });

      expect(markup).not.toContain("Save today&#39;s summary");
      expect(markup).not.toContain("Save today's summary");
      expect(markup).not.toContain("data-flush-now");
      expect(markup).not.toContain("Flush now");
    }
  });

  it("removes standalone current session, stored aggregate, and developer tabs", () => {
    const markup = renderAppShellForTest({ currentView: "dashboard" });

    expect(markup).toContain('data-view="dashboard"');
    expect(markup).toContain('data-view="history"');
    expect(markup).toContain('data-view="rules"');
    expect(markup).not.toContain('data-view="developer"');
    expect(markup).not.toContain('data-view="session"');
    expect(markup).not.toContain('data-view="stored"');
    expect(markup).not.toContain("Developer data");
    expect(markup).not.toContain("Stored Aggregate");
  });

  it("renders the project logo in the main app shell", () => {
    const markup = renderAppShellForTest({ currentView: "dashboard" });

    expect(markup).toContain("brand-mark-sidebar");
    expect(markup).toContain("Cognitive Fingerprint");
    expect(markup).toContain("Aggregate viewer");
  });

  it("renders Singapore language options and translated app chrome", () => {
    const markup = renderAppShellForTest({ currentView: "history", language: "ms" });

    expect(markup).toContain("English");
    expect(markup).toContain("中文");
    expect(markup).toContain("Bahasa Melayu");
    expect(markup).toContain("தமிழ்");
    expect(markup).toContain("Papan pemuka");
    expect(markup).toContain("Sejarah tersimpan");
    expect(markup).toContain("Segar semula data tersimpan");
  });

  it("does not render the old dashboard greeting banner", () => {
    const markup = renderUserDashboardMarkup(
      undefined,
      {
        keystrokeCount: 0,
        flightTimeMedianMs: null,
        mouseMovementCount: 0,
        mouseSpeedMean: null,
        mousePauseCount: 0,
        clickRatePerMin: 0,
        updatedAt: null,
        captureStatus: "starting",
      },
      "zh",
    );

    expect(markup).not.toContain("Private local dashboard");
    expect(markup).not.toContain("这里是已保存的汇总数据。");
    expect(markup).not.toContain("there，这里");
    expect(markup).not.toContain("data-hero-status");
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

    const markup = renderUserDashboardMarkup(latestVector, {
      keystrokeCount: 7,
      flightTimeMedianMs: 115,
      mouseMovementCount: 12,
      mouseSpeedMean: 42,
      mousePauseCount: 2,
      clickRatePerMin: 1.5,
      updatedAt: 1_788_477_600_000,
    });

    expect(markup).toContain("dashboard-stack-compact");
    expect(markup).not.toContain("hero-panel");
    expect(markup).not.toContain("Private local dashboard");
    expect(markup).toContain("Current session");
    expect(markup).toContain("Live aggregate stats");
    expect(markup).toContain("Overall steadiness");
    expect(markup).toContain("Stored daily vector");
    expect(markup).toContain("Vector metadata");
    expect(markup).toContain("Quality");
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
    expect(markup).toContain("42");
    expect(markup).toContain("h_feature");
    expect(markup).toContain("12");
    expect(markup).toContain("h_composite");
    expect(markup).toContain("12");
    expect(markup).toContain("tier2_min_groups");
    expect(markup).toContain("linguistic");
    expect(markup).toContain("usage");
    expect(markup).toContain("Visible in score, not Tier 2 confirmation alone");
    expect(markup).toContain("flight_time_median_ms");
    expect(markup).toContain("higher_worse");
    expect(markup).toContain("Caregiver alert is scheduled only for Tier 2");
    expect(markup).not.toContain("raw_text");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("key_sequence");
  });

  it("shows the overview empty state before any detection history exists", () => {
    const markup = renderDetectionOverview({});

    expect(markup).toContain("Overall steadiness");
    expect(markup).toContain("Steadiness overview");
    expect(markup).toContain("Your steadiness overview will appear");
    expect(markup).not.toContain("Notify my caregiver");
  });

  it("renders a steady tier overview from the real detection trajectory", () => {
    const markup = renderDetectionOverview({
      selfStatus: {
        user_id: "usr_demo_001",
        tier: "tier_0",
        caregiver_disclosure: { shared: false, display_name: null },
        alert_available: false,
      },
      trajectory: [
        { date: "2026-07-01", tier: "tier_0", composite_z: 0.2, drifting_feature_groups: [] },
        { date: "2026-07-02", tier: "tier_0", composite_z: 0.1, drifting_feature_groups: [] },
      ],
    });

    expect(markup).toContain("Overall steadiness");
    expect(markup).toContain("Within your usual range");
    expect(markup).not.toContain("Notify my caregiver");
    expect(markup).not.toContain("raw_text");
    expect(markup).not.toContain("mouse_coordinates");
  });

  it("offers the user-initiated caregiver notification only on an available Tier 2 alert", () => {
    const trajectory = [
      {
        date: "2026-07-01",
        tier: "tier_0" as const,
        composite_z: 0.2,
        drifting_feature_groups: [],
      },
      {
        date: "2026-07-05",
        tier: "tier_2" as const,
        composite_z: 3.1,
        drifting_feature_groups: ["keystroke", "mouse", "linguistic"],
      },
    ];

    const available = renderDetectionOverview({
      selfStatus: {
        user_id: "usr_demo_001",
        tier: "tier_2",
        caregiver_disclosure: { shared: false, display_name: null },
        alert_available: true,
      },
      trajectory,
    });

    expect(available).toContain("A sustained change worth noticing");
    expect(available).toContain("Typing rhythm");
    expect(available).toContain("Mouse steadiness");
    expect(available).toContain("Writing clarity");
    expect(available).toContain("data-notify-caregiver");
    expect(available).toContain("Notify my caregiver");
    expect(available).toContain("not a diagnosis");

    const alreadyShared = renderDetectionOverview({
      selfStatus: {
        user_id: "usr_demo_001",
        tier: "tier_2",
        caregiver_disclosure: { shared: true, display_name: "Mum" },
        alert_available: false,
      },
      trajectory,
    });

    expect(alreadyShared).not.toContain("data-notify-caregiver");
    expect(alreadyShared).toContain("has been notified");
    expect(alreadyShared).toContain("Mum");
  });

  it("renders history from supplied stored vectors", () => {
    const vector = buildDailyFeatureVectorFromSessions({
      localDate: "2026-07-06",
      deviceId: "dev_real_001",
      sessions: [],
    });

    const markup = renderAppShellForTest({
      currentView: "history",
      historyVectors: [vector],
    });

    expect(markup).toContain("Saved history");
    expect(markup).toContain("1 stored daily vectors");
    expect(markup).toContain("2026-07-06");
    expect(markup).not.toContain("2026-06-24");
    expect(markup).not.toContain("Local sample daily vectors, not database values");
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

  it("places live aggregate stats before the evaluation charts on the dashboard", () => {
    const markup = renderUserDashboardMarkup(undefined, {
      keystrokeCount: 7,
      flightTimeMedianMs: 115,
      mouseMovementCount: 12,
      mouseSpeedMean: 42,
      mousePauseCount: 2,
      clickRatePerMin: 1.5,
      updatedAt: 1_788_477_600_000,
    });

    expect(markup.indexOf("Live aggregate stats")).toBeLessThan(
      markup.indexOf("Overall steadiness"),
    );
  });
});
