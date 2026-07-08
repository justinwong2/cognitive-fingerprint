import { describe, expect, it } from "vitest";

import {
  formatOperationError,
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
    monthly_trend_proxy: {
      label: "Monthly trend proxy",
      window_start: "2026-06-06",
      window_end: "2026-07-06",
      scored_day_count: 24,
      proxy_z: 1.42,
      groups: [
        { key: "keystroke", label: "Typing rhythm", mean_z: 1.7, direction: "above usual" },
        { key: "mouse", label: "Mouse steadiness", mean_z: 1.2, direction: "above usual" },
        { key: "linguistic", label: "Writing clarity", mean_z: 1.36, direction: "above usual" },
      ],
      formula: "monthly_proxy_z = mean(monthly mean group_z for multisignal groups)",
      interpretation:
        "A mild shared movement is visible this month; treat it as context for trend review.",
      usage_note:
        "Routine shape is used as context/common-mode data, not as independent change evidence.",
    },
    caregiver_disclosure: { shared: false, display_name: null },
    ...overrides,
  };
}

describe("live activity view", () => {
  it("renders the expanded live session monitor without trend or feature-history panels", () => {
    const markup = renderHistoryView({
      keystrokeCount: 8686,
      flightTimeMedianMs: 108,
      mouseMovementCount: 412,
      mouseSpeedMean: 1.41,
      mousePauseCount: 6,
      clickRatePerMin: 2.2,
      updatedAt: 1_788_477_600_000,
      captureStatus: "active",
    });

    expect(markup).toContain("live-stats-expanded");
    expect(markup).toContain("This session");
    expect(markup).toContain("8,686");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("Movement updates");
    expect(markup).toContain("Resting pauses");
    expect(markup).toContain("Click rhythm");
    expect(markup).toContain("The words you type are never stored.");
    expect(markup).toContain("Saved summary");
    expect(markup).toContain("Flush now");
    expect(markup).toContain("Refresh saved data");
    expect(markup).not.toContain("Your trend");
    expect(markup).not.toContain("Overall steadiness");
    expect(markup).not.toContain("Feature history");
    expect(markup).not.toContain("Raw history graphs");
  });

  it("renders the live activity tab as the expanded monitor in the app shell", () => {
    const markup = renderAppShellForTest({ currentView: "history" });

    expect(markup).toContain("Live activity");
    expect(markup).toContain("live-stats-expanded");
    expect(markup).toContain("The words you type are never stored.");
    expect(markup).toContain("Saved summary");
    expect(markup).toContain("Flush now");
    expect(markup).toContain("data-flush-now");
    expect(markup).toContain("Refresh saved data");
    expect(markup).not.toContain("No history yet");
    expect(markup).not.toContain("Your trend");
    expect(markup).not.toContain("Overall steadiness");
    expect(markup).not.toContain("Feature history");
  });

  it("moves the saved summary widget from settings to live activity", () => {
    const latestVector = {
      user_id: "usr_local_001",
      device_id: "dev_local_001",
      date: "2026-07-04",
      schema_version: "2026-07-04",
      feature_groups: {
        keystroke: { flight_time_median_ms: 115 },
        mouse: { movement_speed_mean: 420 },
        usage: { active_minutes: 183 },
        linguistic: { idea_density_per_10_words: 5.8 },
      },
      quality: {
        usable_day: true,
        session_count: 6,
        source: "captured_local",
      },
    };

    const liveActivity = renderAppShellForTest({
      currentView: "history",
      latestVector,
    });
    expect(liveActivity).toContain("Saved summary");
    expect(liveActivity).toContain("2026-07-04");
    expect(liveActivity).toContain("summary-dropdown");
    expect(liveActivity).toContain("Typing rhythm");
    expect(liveActivity).toContain("Writing clarity");
    expect(liveActivity).not.toContain("flight_time_median_ms");

    const settings = renderAppShellForTest({
      currentView: "developer",
      latestVector,
    });
    expect(settings).not.toContain("Saved summary");
    expect(settings).not.toContain("2026-07-04");
    expect(settings).not.toContain("flight_time_median_ms");
  });

  it("renders user and caregiver functions in settings", () => {
    const markup = renderAppShellForTest({
      currentView: "developer",
      displayName: "Alice",
      setupProfile: {
        display_name: "Alice",
        age_range: "60_69",
        caregiver: {
          display_name: "Mum",
          email: "mum@example.test",
          sharing_consent: true,
        },
      },
    });

    expect(markup).toContain("Username");
    expect(markup).toContain("Alice");
    expect(markup).toContain("Export setup");
    expect(markup).toContain("Import setup");
    expect(markup).toContain("Reset application");
    expect(markup).toContain("data-reset-application");
    expect(markup).toContain("Caregivers");
    expect(markup).toContain("Mum");
    expect(markup).toContain("mum@example.test");
    expect(markup).toContain("Caregiver name");
    expect(markup).toContain("data-caregiver-name");
    expect(markup).toContain("Caregiver email");
    expect(markup).toContain("data-caregiver-email");
    expect(markup).toContain("Resend invite");
    expect(markup).toContain("data-send-caregiver-invite");
  });

  it("uses the saved caregiver name in the dashboard sharing card", () => {
    const markup = renderAppShellForTest({
      currentView: "dashboard",
      setupProfile: {
        display_name: "Alice",
        age_range: "60_69",
        caregiver: {
          display_name: "Mum",
          email: "mum@example.test",
          sharing_consent: true,
        },
      },
      dashboard: buildDashboardModelFixture({
        caregiver_disclosure: { shared: false, display_name: null },
      }),
    });

    expect(markup).toContain("Who can see this");
    expect(markup).toContain("<h2>Mum</h2>");
    expect(markup).not.toContain("<h2>Sarah</h2>");
  });

  it("keeps the shared steadiness series helper windowed by range", () => {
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

    expect(markup).toContain(
      "Your rhythm has held steady — with one gentle change we're watching.",
    );
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("Writing clarity");
    expect(markup).toContain("steadiness-domain-card");
    expect(markup).toContain('class="status-title status-title-watch"');
    expect(markup).not.toContain("watch · not an alarm");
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
  it("explains flush upload failures without exposing the raw IPC wrapper", () => {
    const message = formatOperationError(
      "Save unavailable",
      new Error(
        "Error invoking remote method 'daily-features:flush-now': DailyFeatureClientError: API request failed. Check that the API is running and reachable at http://localhost:8000/v1/ingest/daily-features. fetch failed",
      ),
    );

    expect(message).toBe(
      "Save unavailable: API not reachable at http://localhost:8000. Start the API or update desktop/.env API_BASE_URL, then try again.",
    );
    expect(message).not.toContain("Error invoking remote method");
    expect(message).not.toContain("DailyFeatureClientError");
  });

  it("does not render the save summary action on the dashboard page", () => {
    const markup = renderAppShellForTest({ currentView: "dashboard" });

    expect(markup).toContain("Overview");
    expect(markup).toContain("Cognitive Fingerprint");
    expect(markup).toContain("User view");
    expect(markup).toContain("Refresh");
    expect(markup).not.toContain("Refresh saved data");
    expect(markup).not.toContain("Saved summary");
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
    expect(markup).not.toContain("Segar semula data tersimpan");
  });

  it("only renders the flush action on the live activity page", () => {
    for (const currentView of ["dashboard", "rules", "developer"] as const) {
      const markup = renderAppShellForTest({ currentView });

      expect(markup).not.toContain("Save today&#39;s summary");
      expect(markup).not.toContain("Save today's summary");
      expect(markup).not.toContain("data-flush-now");
      expect(markup).not.toContain("Flush now");
    }

    const liveActivityMarkup = renderAppShellForTest({ currentView: "history" });

    expect(liveActivityMarkup).toContain("Flush now");
    expect(liveActivityMarkup).toContain("data-flush-now");
  });

  it("renders the installed-app left rail on the user view", () => {
    const markup = renderAppShellForTest({ currentView: "dashboard" });

    expect(markup).toContain('data-view="dashboard"');
    expect(markup).toContain('data-view="history"');
    expect(markup).toContain('data-view="rules"');
    expect(markup).toContain('data-view="developer"');
    expect(markup).toContain("How it's measured");
    expect(markup).toContain("Who can see this");
    expect(markup).toContain("Settings");
    expect(markup).toContain("Waiting for saved data");
    expect(markup).not.toContain("Stored Aggregate");
  });

  it("renders the sidebar week note from the current dashboard state", () => {
    const steady = renderAppShellForTest({
      currentView: "dashboard",
      dashboard: buildDashboardModelFixture({
        tier: null,
        groups: [
          { key: "keystroke", label: "Typing rhythm", drifting: false },
          { key: "mouse", label: "Mouse steadiness", drifting: false },
          { key: "linguistic", label: "Writing clarity", drifting: false },
          { key: "usage", label: "Routine shape", drifting: false },
        ],
        caregiver_disclosure: { shared: true, display_name: "Sarah" },
      }),
    });
    expect(steady).toContain("This week looked steady");
    expect(steady).toContain("you and Sarah");

    const watch = renderAppShellForTest({
      currentView: "dashboard",
      dashboard: buildDashboardModelFixture({
        tier: "tier_1",
        groups: [
          { key: "keystroke", label: "Typing rhythm", drifting: true },
          { key: "mouse", label: "Mouse steadiness", drifting: false },
          { key: "linguistic", label: "Writing clarity", drifting: false },
          { key: "usage", label: "Routine shape", drifting: false },
        ],
      }),
    });
    expect(watch).toContain("One gentle change");
    expect(watch).toContain("typing rhythm");

    const calibrating = renderAppShellForTest({
      currentView: "dashboard",
      dashboard: buildDashboardModelFixture({
        calibrating: true,
        usable_day_count: 12,
        baseline_usable_days: 42,
      }),
    });
    expect(calibrating).toContain("Still learning your rhythm");
    expect(calibrating).toContain("12 of 42 usable baseline days");
  });

  it("renders the configured profile name in the sidebar", () => {
    const markup = renderAppShellForTest({
      currentView: "dashboard",
      displayName: "Alice",
    });

    expect(markup).toContain("Alice");
    expect(markup).toContain("<span>A</span>");
    expect(markup).toContain("this device");
    expect(markup).not.toContain("Margaret");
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
          movement_speed_mean: 420,
          click_rate_per_min: 2,
        },
        usage: {
          active_minutes: 183,
        },
        linguistic: {
          idea_density_per_10_words: 5.8,
        },
      },
      quality: {
        usable_day: true,
        session_count: 6,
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

    expect(markup).toContain("Your rhythm has held steady.");
    expect(markup).toContain("Most signals are inside your normal range.");
    expect(markup).toContain('data-dashboard-range="day"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain("today · 4 signals");
    expect(markup).toContain("daily-steadiness-chart");
    expect(markup).toContain("normal range");
    expect(markup).toContain("Keystroke");
    expect(markup).toContain("flight time");
    expect(markup).toContain("115 ms");
    expect(markup).toContain("Mouse");
    expect(markup).toContain("movement speed");
    expect(markup).toContain("420 px/ms");
    expect(markup).toContain("Usage");
    expect(markup).toContain("active minutes");
    expect(markup).toContain("183 min");
    expect(markup).toContain("Linguistic");
    expect(markup).toContain("idea density");
    expect(markup).toContain("5.8 /10 words");
    expect(markup).toContain("higher worse");
    expect(markup).toContain("lower worse");
    expect(markup).not.toContain("8:12a");
    expect(markup).not.toContain("documents");
    expect(markup).not.toContain("browsing");
    expect(markup).toContain("your normal range");
    expect(markup).not.toContain("trip · recovered");
    expect(markup).not.toContain("if this continues");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("Writing clarity");
    expect(markup).toContain("steadiness-domain-card");
    expect(markup).toContain("Current session");
    expect(markup).toContain("This session");
    expect(markup).toContain("data-live-widget");
    expect(markup).toContain("data-live-stats-drag-handle");
    expect(markup).toContain("The words you type are never stored.");
    expect(markup).toContain("Calibration progress");
    expect(markup).toContain("21 usable baseline days complete");
    expect(markup).toContain("Who can see this");
    expect(markup).toContain("No caregiver invited yet");
    expect(markup).toContain("Only you can see this");
    expect(markup).toContain("Send invite");
    expect(markup).toContain("data-send-caregiver-invite");
    expect(markup).toContain("Refresh");
    expect(markup).not.toContain("Saved summary");
    expect(markup).not.toContain("Vector metadata");
    expect(markup).not.toContain("click_rate_per_min");
    expect(markup).not.toContain("raw-card-wide");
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
    expect(markup).not.toContain("signal-card-grid");
    expect(markup).not.toContain("group-chip");
  });

  it("renders the projected steadiness line on the month dashboard range", () => {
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
      "en",
      undefined,
      "month",
    );

    expect(markup).toContain('data-dashboard-range="month"');
    expect(markup).not.toContain("time range");
    expect(markup).toContain("last 3 months");
    expect(markup).toContain("data-dashboard-month-range");
    expect(markup).not.toContain("data-dashboard-week-range");
    expect(markup).toContain("steadiness-trend");
    expect(markup).toContain("Monthly trend proxy");
    expect(markup).toContain("24 scored days");
    expect(markup).toContain("Routine shape is used as context");
    expect(markup).toContain("trip · recovered");
    expect(markup).toContain("if this continues");
    expect(markup).not.toContain("daily-steadiness-chart");
  });

  it("uses a separate week slider on the week dashboard range", () => {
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
      "en",
      undefined,
      "week",
      undefined,
      4,
      2,
    );

    expect(markup).toContain('data-dashboard-range="week"');
    expect(markup).not.toContain("time range");
    expect(markup).toContain("last 4 weeks");
    expect(markup).toContain("data-dashboard-week-range");
    expect(markup).not.toContain("data-dashboard-month-range");
    expect(markup).not.toContain("Monthly trend proxy");
    expect(markup).not.toContain("daily-steadiness-chart");
  });

  it("renders the user-facing measurement explainer", () => {
    const shell = renderAppShellForTest({ currentView: "rules" });
    const markup = renderDetectionRulesView();

    expect(shell).toContain("How it's measured");
    expect(shell).toContain('data-view="rules"');
    expect(markup).toContain("We compare today with your own usual rhythm.");
    expect(markup).toContain("The app does not score you against other people.");
    expect(markup).toContain("Learn your baseline");
    expect(markup).toContain("42");
    expect(markup).toContain("Compare today to usual");
    expect(markup).toContain("Point changes the same way");
    expect(markup).toContain("Pool the usable signals");
    expect(markup).toContain("Account for usage");
    expect(markup).toContain("Look for persistence");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("Daily usage");
    expect(markup).toContain("Writing clarity");
    expect(markup).toContain("Overall steadiness is a pooled distance from your usual range.");
    expect(markup).toContain("This is not a diagnosis.");
    expect(markup).toContain(
      "Raw text, key sequences, private window titles, and mouse coordinates are not uploaded.",
    );
    expect(markup).not.toContain("Benchmark and alert rules");
    expect(markup).not.toContain("api/config/detection.yaml");
    expect(markup).not.toContain("api/app/notifications/alerting.py");
    expect(markup).not.toContain("baseline_usable_days");
    expect(markup).not.toContain("h_feature");
    expect(markup).not.toContain("h_composite");
    expect(markup).not.toContain("tier2_min_groups");
    expect(markup).not.toContain("semantic_coherence_global");
    expect(markup).not.toContain("flight_time_median_ms");
    expect(markup).not.toContain("higher_worse");
    expect(markup).not.toContain("raw_text");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("key_sequence");
  });

  it("renders stored aggregate signal groups without vector metadata or quality widgets", () => {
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
    vector.feature_groups.linguistic = {
      idea_density_per_10_words: 5.8,
      self_correction_rate: 0.2,
    };

    const markup = renderDailyFeatureMarkup(vector);

    expect(markup).toContain("2026-07-04");
    expect(markup).toContain("summary-dropdown-list");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("Time between keys");
    expect(markup).toContain("Typing rhythm range");
    expect(markup).toContain("Key hold time");
    expect(markup).toContain("Typing pace");
    expect(markup).toContain("Backspace rhythm");
    expect(markup).toContain("Typing pauses");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("Mouse speed");
    expect(markup).toContain("Mouse speed range");
    expect(markup).toContain("Pointer directness");
    expect(markup).toContain("Mouse pauses");
    expect(markup).toContain("Pause length");
    expect(markup).toContain("Click pace");
    expect(markup).toContain("Mouse movement");
    expect(markup).toContain("Daily routine");
    expect(markup).toContain("Active time");
    expect(markup).toContain("Work sessions");
    expect(markup).toContain("Typical session length");
    expect(markup).toContain("Routine variability");
    expect(markup).toContain("Writing clarity");
    expect(markup).toContain("Idea density");
    expect(markup).toContain("Self-corrections");
    expect(markup).not.toContain("flight_time_median_ms");
    expect(markup).not.toContain("movement_speed_mean");
    expect(markup).not.toContain("active_minutes");
    expect(markup).not.toContain("idea_density_per_10_words");
    expect(markup).not.toContain("Vector metadata");
    expect(markup).not.toContain("Quality");
    expect(markup).not.toContain("user_id");
    expect(markup).not.toContain("device_id");
    expect(markup).not.toContain("schema_version");
    expect(markup).not.toContain("usable_day");
    expect(markup).not.toContain("source");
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

    expect(markup).toContain("This session");
    expect(markup).toContain("Keystrokes");
    expect(markup).toContain("7");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("115 ms");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("42 px/ms");
    expect(markup).toContain("The words you type are never stored.");
    expect(markup).not.toContain("mouseSpeedMean");
    expect(markup).not.toContain("mousePauseCount");
    expect(markup).not.toContain("clickRatePerMin");
    expect(markup).not.toContain("keycode");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("raw_text");
  });
});
