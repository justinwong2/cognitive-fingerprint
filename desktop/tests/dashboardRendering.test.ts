import { describe, expect, it } from "vitest";

import {
  renderAppShellForTest,
  renderDailyFeatureMarkup,
  renderDetectionRulesView,
  renderHistoryView,
  renderLiveStatsMarkup,
  renderUserDashboardMarkup,
  windowSteadinessPoints,
} from "../src/renderer/app";
import { buildDailyFeatureVectorFromSessions } from "../src/sync/dayStore";
import type { DashboardModel, SteadinessPoint } from "../src/sync/dailyFeatureClient";

const BANNED_STATUS_WORDS = ["decline", "dementia", "cognitive", "impairment"];

function buildSteadinessPoints(count: number, unscoredPrefix: number): SteadinessPoint[] {
  const points: SteadinessPoint[] = [];
  const end = new Date("2026-07-06T00:00:00Z").getTime();
  for (let index = 0; index < count; index += 1) {
    const date = new Date(end - (count - 1 - index) * 86_400_000).toISOString().slice(0, 10);
    points.push({
      date,
      composite_z: index < unscoredPrefix ? null : Number((index / count).toFixed(3)),
      tier: index === count - 1 ? 2 : 0,
    });
  }
  return points;
}

function buildDashboardModelFixture(overrides: Partial<DashboardModel> = {}): DashboardModel {
  return {
    user_id: "usr_demo_001",
    calibrating: false,
    usable_day_count: 116,
    baseline_usable_days: 42,
    tier: "tier_2",
    status: {
      headline: "A sustained change across a few signals.",
      detail:
        "Several patterns have stayed different from your usual baseline for a while. " +
        "This isn't a diagnosis, but it may be worth a caring conversation.",
    },
    groups: [
      { key: "keystroke", label: "Typing rhythm", drifting: true },
      { key: "mouse", label: "Mouse steadiness", drifting: true },
      { key: "linguistic", label: "Writing clarity", drifting: false },
      { key: "usage", label: "Routine shape", drifting: false },
    ],
    overall_steadiness: buildSteadinessPoints(60, 10),
    caregiver_disclosure: { shared: false, display_name: null },
    ...overrides,
  };
}

function buildHistoryVectorFixture(
  date: string,
  shift = 0,
): ReturnType<typeof createDailyFeatureVector> {
  return createDailyFeatureVector(date, shift);
}

function createDailyFeatureVector(date: string, shift: number) {
  return {
    user_id: "usr_demo_001",
    device_id: "dev_demo_001",
    date,
    schema_version: "2026-07-04",
    feature_groups: {
      keystroke: {
        flight_time_median_ms: 115 + shift,
        flight_time_iqr_ms: 40 + shift,
        hold_time_median_ms: 80 + shift,
        hold_time_iqr_ms: 20,
        typing_speed_keys_per_min: 120 - shift,
        backspace_rate_per_100_keys: 4,
        pause_rate_per_100_keys: 3,
      },
      mouse: {
        movement_speed_mean: 420 - shift,
        movement_speed_variability: 110 + shift,
        path_efficiency: 0.74,
        pause_count: 20 + shift,
        pause_duration_mean_ms: 840 + shift,
        click_rate_per_min: 3.1,
        movement_count: 468,
      },
      usage: {
        active_minutes: 92 - shift,
        session_count: 4,
        session_length_mean_minutes: 23,
        routine_variability: shift / 100,
      },
      linguistic: {
        idea_density_per_10_words: 5.8 - shift / 10,
        mattr: 0.72,
        pronoun_noun_ratio: 0.31 + shift / 100,
        mean_sentence_length_words: 14.2,
        self_correction_rate_per_100_words: 2.1 + shift / 10,
      },
    },
    quality: {
      usable_day: true,
      session_count: 4,
      source: "captured_local",
    },
  };
}

function buildHistoryVectorFixtures() {
  return [
    buildHistoryVectorFixture("2026-07-01", 0),
    buildHistoryVectorFixture("2026-07-02", 1),
    buildHistoryVectorFixture("2026-07-03", 2),
    buildHistoryVectorFixture("2026-07-04", 3),
  ];
}

describe("shared dashboard history view", () => {
  it("renders the real overall-steadiness trend with range filters", () => {
    const markup = renderHistoryView(buildDashboardModelFixture(), "all");

    expect(markup).toContain("Overall steadiness");
    expect(markup).toContain("steadiness-trend");
    expect(markup).toContain('data-range="month"');
    expect(markup).toContain('data-range="year"');
    expect(markup).toContain('data-range="all"');
    expect(markup).toContain("tier-2");
    expect(markup).not.toContain("usr_local_history_001");
    expect(markup).not.toContain("Local sample daily vectors");
    expect(markup).not.toContain("NaN");
  });

  it("renders unscored days as gaps, not fake values", () => {
    const model = buildDashboardModelFixture({
      overall_steadiness: buildSteadinessPoints(20, 5),
    });

    const markup = renderHistoryView(model, "all");

    const dotCount = markup.split('class="steadiness-dot').length - 1;
    expect(dotCount).toBe(15);
    expect(markup).not.toContain("NaN");
  });

  it("shows a waiting state instead of sample vectors when no dashboard is loaded", () => {
    const markup = renderAppShellForTest({ currentView: "history" });

    expect(markup).not.toContain("usr_local_history_001");
    expect(markup).not.toContain("Local sample daily vectors");
    expect(markup).not.toContain("History raw data");
    expect(markup).toContain("No history yet");
  });

  it("windows the series client-side by range", () => {
    const points = buildSteadinessPoints(120, 0);

    expect(windowSteadinessPoints(points, "all")).toHaveLength(120);
    expect(windowSteadinessPoints(points, "year")).toHaveLength(120);
    const month = windowSteadinessPoints(points, "month");
    expect(month.length).toBeLessThanOrEqual(32);
    expect(month.at(-1)?.date).toBe("2026-07-06");
    expect(month[0]?.date >= "2026-06-05").toBe(true);
  });
});

describe("shared dashboard status and group chips", () => {
  it("surfaces the plain-language status and group chips on the user dashboard", () => {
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
      },
      "Hsuen",
      buildDashboardModelFixture(),
    );

    expect(markup).toContain("A sustained change across a few signals.");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("Writing clarity");
    expect(markup).toContain("Routine shape");
    expect(markup).toContain("steadiness-domain-card");
    expect(markup).toContain('class="status-title status-title-watch"');
    expect(markup).toContain("Worth checking");
    expect(markup).toContain("No concern");
    expect(markup).not.toContain("group-chip");
    for (const banned of BANNED_STATUS_WORDS) {
      expect(markup.toLowerCase()).not.toContain(banned);
    }
  });

  it("discloses caregiver sharing only when something was shared", () => {
    const shared = renderUserDashboardMarkup(
      undefined,
      {
        keystrokeCount: 0,
        flightTimeMedianMs: null,
        mouseMovementCount: 0,
        mouseSpeedMean: null,
        mousePauseCount: 0,
        clickRatePerMin: 0,
        updatedAt: null,
      },
      "Hsuen",
      buildDashboardModelFixture({
        caregiver_disclosure: { shared: true, display_name: "Mum" },
      }),
    );

    expect(shared).toContain("Mum");
    expect(shared).toContain("Shared with");

    const notShared = renderUserDashboardMarkup(
      undefined,
      {
        keystrokeCount: 0,
        flightTimeMedianMs: null,
        mouseMovementCount: 0,
        mouseSpeedMean: null,
        mousePauseCount: 0,
        clickRatePerMin: 0,
        updatedAt: null,
      },
      "Hsuen",
      buildDashboardModelFixture(),
    );

    expect(notShared).not.toContain("Shared with");
  });
});

describe("calibrating banner", () => {
  const calibrating = buildDashboardModelFixture({
    calibrating: true,
    usable_day_count: 12,
    tier: null,
    status: null,
    groups: [
      { key: "keystroke", label: "Typing rhythm", drifting: false },
      { key: "mouse", label: "Mouse steadiness", drifting: false },
      { key: "linguistic", label: "Writing clarity", drifting: false },
      { key: "usage", label: "Routine shape", drifting: false },
    ],
    overall_steadiness: buildSteadinessPoints(12, 12),
  });

  it("shows learning progress instead of the trend in the history view", () => {
    const markup = renderHistoryView(calibrating, "all");

    expect(markup).toContain("Learning your rhythm");
    expect(markup).toContain("day 12 of 42");
    expect(markup).not.toContain("steadiness-trend");
    expect(markup).not.toContain("group-chip-drifting");
  });

  it("hides tier and drift language on the user dashboard while calibrating", () => {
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
      },
      "Hsuen",
      calibrating,
    );

    expect(markup).toContain("Learning your rhythm");
    expect(markup).toContain("day 12 of 42");
    expect(markup).not.toContain("sustained change");
    expect(markup).not.toContain("group-chip");
  });
});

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

  it("renders the multilingual selector in the app chrome", () => {
    const markup = renderAppShellForTest({ currentView: "dashboard", language: "ms" });

    expect(markup).toContain("data-language-select");
    expect(markup).toContain("English");
    expect(markup).toContain("Bahasa Melayu");
    expect(markup).toContain("Papan pemuka");
    expect(markup).toContain("Segar semula data tersimpan");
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

    expect(markup).toContain("Within usual range");
    expect(markup).toContain("Your patterns look steady compared to your own baseline.");
    expect(markup).toContain("Worth checking");
    expect(markup).toContain("Usual range");
    expect(markup).toContain("No concern");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("Writing clarity");
    expect(markup).toContain("Routine shape");
    expect(markup).toContain("steadiness-domain-card");
    expect(markup).toContain("Caregiver sharing");
    expect(markup).toContain("Current session");
    expect(markup).toContain("Live aggregate stats");
    expect(markup).toContain("Calibration progress");
    expect(markup).toContain("21 usable baseline days complete");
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
    expect(markup).not.toContain("signal-card-grid");
    expect(markup).not.toContain("group-chip");
  });

  it("renders raw feature history graphs below the main history trend", () => {
    const markup = renderHistoryView(
      buildDashboardModelFixture(),
      "all",
      buildHistoryVectorFixtures(),
    );

    expect(markup).toContain("Overall steadiness");
    expect(markup).toContain("Feature history");
    expect(markup).toContain("Raw history graphs");
    expect(markup).toContain("keystroke.flight_time_median_ms");
    expect(markup).toContain("mouse.movement_speed_mean");
    expect(markup.indexOf("Overall steadiness")).toBeLessThan(markup.indexOf("Feature history"));
    expect(markup).not.toContain("Detection engine");
    expect(markup).not.toContain("Benchmark and alert rules");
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
    expect(markup).toContain("h_composite");
    expect(markup).toContain("12");
    expect(markup).not.toContain("85");
    expect(markup).not.toContain("250");
    expect(markup).toContain("tier2_min_groups");
    expect(markup).toContain("usage");
    expect(markup).toContain("linguistic");
    expect(markup).toContain("idea_density_per_10_words");
    expect(markup).toContain("semantic_coherence_global");
    expect(markup).toContain("24 metrics");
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
