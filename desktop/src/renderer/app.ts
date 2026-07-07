import type { DailyFeatureReadback, DailyFeatureVector } from "../sync/dailyFeatureClient";
import { type ConsentBridge, mountConsentGate } from "./consent";

export const desktopRendererToolingStatus = "ready" as const;

type ViewMode = "dashboard" | "history" | "rules" | "developer";
type ThemeMode = "light" | "dark";

interface DailyFeatureBridge {
  flushNow: () => Promise<unknown>;
  uploadTodayDailyFeature?: () => Promise<unknown>;
  fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
}

interface LiveStatsSnapshot {
  keystrokeCount: number;
  flightTimeMedianMs: number | null;
  mouseMovementCount: number;
  mouseSpeedMean: number | null;
  mousePauseCount: number;
  clickRatePerMin: number;
  updatedAt: number | null;
  captureStatus?: "starting" | "active" | "failed";
}

interface LiveStatsBridge {
  fetchCurrentLiveStats: () => Promise<LiveStatsSnapshot>;
  onLiveStatsUpdate: (listener: (stats: LiveStatsSnapshot) => void) => () => void;
}

interface DashboardState {
  displayName: string;
  currentView: ViewMode;
  theme: ThemeMode;
  latestVector?: DailyFeatureVector;
  liveStats: LiveStatsSnapshot;
  operationStatus: string;
}

declare global {
  interface Window {
    cognitiveFingerprint?: {
      status: "ready";
      consent?: ConsentBridge;
      profile?: {
        displayName: string;
      };
      dailyFeatures: DailyFeatureBridge;
      liveStats: LiveStatsBridge;
    };
  }
}

const EMPTY_LIVE_STATS: LiveStatsSnapshot = {
  keystrokeCount: 0,
  flightTimeMedianMs: null,
  mouseMovementCount: 0,
  mouseSpeedMean: null,
  mousePauseCount: 0,
  clickRatePerMin: 0,
  updatedAt: null,
  captureStatus: "starting",
};

const HISTORY_VECTORS: readonly DailyFeatureVector[] = [
  createHistoryVector("2026-06-24", 118, 42, 82, 22, 410, 108, 0.74, 20, 840, 3.1, 468, 92, 4, 23),
  createHistoryVector("2026-06-25", 116, 39, 81, 23, 426, 112, 0.75, 19, 810, 3.4, 492, 96, 4, 24),
  createHistoryVector(
    "2026-06-26",
    121,
    44,
    84,
    21,
    418,
    115,
    0.73,
    21,
    850,
    3.2,
    475,
    88,
    3,
    29.333,
  ),
  createHistoryVector(
    "2026-06-27",
    119,
    41,
    80,
    24,
    432,
    109,
    0.76,
    18,
    790,
    3.6,
    505,
    101,
    5,
    20.2,
  ),
  createHistoryVector(
    "2026-06-28",
    124,
    46,
    83,
    20,
    405,
    121,
    0.72,
    24,
    910,
    2.9,
    444,
    79,
    3,
    26.333,
  ),
  createHistoryVector("2026-06-29", 126, 48, 85, 19, 398, 126, 0.71, 26, 940, 2.8, 430, 75, 3, 25),
  createHistoryVector("2026-06-30", 122, 43, 82, 21, 414, 118, 0.73, 23, 875, 3, 461, 84, 4, 21),
  createHistoryVector(
    "2026-07-01",
    117,
    40,
    80,
    24,
    436,
    110,
    0.76,
    18,
    805,
    3.5,
    512,
    104,
    5,
    20.8,
  ),
  createHistoryVector(
    "2026-07-02",
    118,
    41,
    79,
    23,
    429,
    108,
    0.75,
    19,
    820,
    3.4,
    498,
    98,
    4,
    24.5,
  ),
  createHistoryVector(
    "2026-07-03",
    120,
    44,
    81,
    22,
    416,
    114,
    0.74,
    21,
    860,
    3.2,
    482,
    93,
    4,
    23.25,
  ),
  createHistoryVector(
    "2026-07-04",
    123,
    45,
    83,
    20,
    408,
    119,
    0.72,
    23,
    895,
    3,
    455,
    86,
    3,
    28.667,
  ),
  createHistoryVector(
    "2026-07-05",
    119,
    42,
    82,
    22,
    421,
    113,
    0.74,
    20,
    845,
    3.3,
    486,
    94,
    4,
    23.5,
  ),
] as const;

const NAV_ITEMS: readonly { view: ViewMode; label: string; group: string }[] = [
  { view: "dashboard", label: "User view", group: "Observe" },
  { view: "history", label: "History", group: "Measure" },
  { view: "rules", label: "Detection rules", group: "Inspect" },
  { view: "developer", label: "Developer data", group: "Inspect" },
] as const;

const USER_STEADINESS_POINTS = [
  48, 54, 58, 47, 53, 50, 57, 45, 52, 49, 51, 46, 44, 48, 50, 52, 47, 49, 45, 46, 42, 44, 40, 43,
  47, 42, 44, 48, 51, 53, 49,
] as const;

const DETECTION_CONFIG_REFERENCE = "api/config/detection.yaml";
const DETECTION_ALERT_REFERENCE = "api/app/notifications/alerting.py";

const DETECTION_RULES = {
  baseline: {
    baselineUsableDays: 21,
    sdFloor: 0.001,
    covarianceShrinkage: 0.9,
  },
  cusum: {
    allowanceK: 0.5,
    featureThreshold: 85,
    compositeThreshold: 250,
  },
  tiers: {
    groupAlarmMinMetrics: 2,
    tier1SustainDays: 1,
    tier2MinGroups: 2,
    tier2SustainDays: 1,
  },
  recovery: {
    recoveryBand: 0.5,
    recoveryDays: 7,
  },
  featureGroups: [
    { group: "keystroke", countsTowardTier2: true },
    { group: "mouse", countsTowardTier2: true },
    { group: "usage", countsTowardTier2: false },
  ],
  metrics: [
    ["keystroke", "flight_time_median_ms", "higher_worse", "researched"],
    ["keystroke", "flight_time_iqr_ms", "higher_worse", "researched"],
    ["keystroke", "hold_time_median_ms", "higher_worse", "researched"],
    ["keystroke", "hold_time_iqr_ms", "higher_worse", "researched"],
    ["keystroke", "typing_speed_keys_per_min", "lower_worse", "researched"],
    ["keystroke", "backspace_rate_per_100_keys", "higher_worse", "assumed"],
    ["keystroke", "pause_rate_per_100_keys", "higher_worse", "design-doc"],
    ["mouse", "movement_speed_mean", "lower_worse", "assumed"],
    ["mouse", "movement_speed_variability", "higher_worse", "design-doc"],
    ["mouse", "path_efficiency", "lower_worse", "design-doc"],
    ["mouse", "pause_count", "higher_worse", "design-doc"],
    ["mouse", "pause_duration_mean_ms", "higher_worse", "design-doc"],
    ["mouse", "click_rate_per_min", "lower_worse", "assumed"],
    ["mouse", "movement_count", "lower_worse", "design-doc"],
    ["usage", "active_minutes", "lower_worse", "assumed"],
    ["usage", "session_count", "lower_worse", "assumed"],
    ["usage", "session_length_mean_minutes", "lower_worse", "assumed"],
    ["usage", "routine_variability", "higher_worse", "assumed"],
  ],
} as const;

const HISTORY_GRAPH_FIELDS = [
  "quality.session_count",
  "keystroke.flight_time_median_ms",
  "keystroke.flight_time_iqr_ms",
  "keystroke.hold_time_median_ms",
  "keystroke.hold_time_iqr_ms",
  "keystroke.typing_speed_keys_per_min",
  "keystroke.backspace_rate_per_100_keys",
  "keystroke.pause_rate_per_100_keys",
  "mouse.movement_speed_mean",
  "mouse.movement_speed_variability",
  "mouse.path_efficiency",
  "mouse.pause_count",
  "mouse.pause_duration_mean_ms",
  "mouse.click_rate_per_min",
  "mouse.movement_count",
  "usage.active_minutes",
  "usage.session_count",
  "usage.session_length_mean_minutes",
  "usage.routine_variability",
] as const;

function createHistoryVector(
  date: string,
  flightTimeMedianMs: number,
  flightTimeIqrMs: number,
  holdTimeMedianMs: number,
  typingSpeedKeysPerMin: number,
  movementSpeedMean: number,
  movementSpeedVariability: number,
  pathEfficiency: number,
  pauseCount: number,
  pauseDurationMeanMs: number,
  clickRatePerMin: number,
  movementCount: number,
  activeMinutes: number,
  sessionCount: number,
  sessionLengthMeanMinutes: number,
): DailyFeatureVector {
  return {
    user_id: "usr_local_history_001",
    device_id: "dev_local_history_001",
    date,
    schema_version: "2026-07-04",
    feature_groups: {
      keystroke: {
        flight_time_median_ms: flightTimeMedianMs,
        flight_time_iqr_ms: flightTimeIqrMs,
        hold_time_median_ms: holdTimeMedianMs,
        hold_time_iqr_ms: 20,
        typing_speed_keys_per_min: typingSpeedKeysPerMin,
        backspace_rate_per_100_keys: 4.5,
        pause_rate_per_100_keys: 3,
      },
      mouse: {
        movement_speed_mean: movementSpeedMean,
        movement_speed_variability: movementSpeedVariability,
        path_efficiency: pathEfficiency,
        pause_count: pauseCount,
        pause_duration_mean_ms: pauseDurationMeanMs,
        click_rate_per_min: clickRatePerMin,
        movement_count: movementCount,
      },
      usage: {
        active_minutes: activeMinutes,
        session_count: sessionCount,
        session_length_mean_minutes: sessionLengthMeanMinutes,
        routine_variability: 0,
      },
    },
    quality: {
      usable_day: true,
      session_count: sessionCount,
      source: "local_history",
    },
  };
}

export function getRuntimeStatusText(): string {
  return "Tracking locally";
}

export function getNextTheme(theme: ThemeMode): ThemeMode {
  return theme === "light" ? "dark" : "light";
}

export function renderDailyFeatureMarkup(vector: DailyFeatureVector): string {
  return `
    <section class="panel latest-vector" aria-labelledby="latest-vector-title">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Stored daily vector</p>
          <h2 id="latest-vector-title">${escapeHtml(vector.date)}</h2>
        </div>
      </div>
      ${renderVectorMetadata(vector)}
      ${renderQuality(vector)}
      ${renderFeatureGroups(vector)}
    </section>
  `;
}

export function renderLiveStatsMarkup(stats: LiveStatsSnapshot): string {
  return `
    <div class="section-heading">
      <div>
        <p class="eyebrow">Current session</p>
        <h2 id="live-stats-title">Live aggregate stats</h2>
      </div>
      <p class="status">${getLiveStatsStatusText(stats)}</p>
    </div>
    ${
      stats.captureStatus === "failed"
        ? '<p class="warning-note">Native input tracking did not start. Rebuild or reinstall uiohook-napi, then restart the desktop app.</p>'
        : ""
    }
    <div class="live-stats-grid">
      ${renderLiveMetric("keystrokeCount", stats.keystrokeCount.toString())}
      ${renderLiveMetric("flightTimeMedianMs", formatNullableMetricValue(stats.flightTimeMedianMs, "ms"))}
      ${renderLiveMetric("mouseMovementCount", stats.mouseMovementCount.toString())}
      ${renderLiveMetric("mouseSpeedMean", formatNullableMetricValue(stats.mouseSpeedMean, "px/s"))}
      ${renderLiveMetric("mousePauseCount", stats.mousePauseCount.toString())}
      ${renderLiveMetric("clickRatePerMin", formatMetricValue(stats.clickRatePerMin, "/min"))}
      ${renderLiveMetric("updatedAt", formatTimestamp(stats.updatedAt))}
      ${renderLiveMetric("captureStatus", stats.captureStatus ?? "unknown")}
    </div>
  `;
}

export function renderUserDashboardMarkup(
  vector: DailyFeatureVector | undefined,
  stats: LiveStatsSnapshot,
  displayName = "there",
): string {
  return `
    <section class="user-view" aria-labelledby="dashboard-title">
      <p class="sr-only">User view for ${escapeHtml(displayName)}</p>
      <section class="panel live-stats user-live-stats" aria-labelledby="live-stats-title" data-live-stats-panel>
        ${renderLiveStatsMarkup(stats)}
      </section>

      <section class="steady-panel" aria-labelledby="dashboard-title">
        <div class="steady-heading">
          <div>
            <p class="eyebrow">Overall steadiness</p>
            <h1 id="dashboard-title">Within usual range</h1>
            <p>Your patterns look steady compared to your own baseline.</p>
          </div>
          <div class="updated-block">
            <span>Last updated</span>
            <strong>${vector ? escapeHtml(formatReadableDate(vector.date)) : "Waiting for saved data"}</strong>
          </div>
        </div>
        ${renderSteadinessChart(USER_STEADINESS_POINTS, "Composite steadiness over the last 60 days", ["High", "Usual range", "Low"])}
      </section>

      <section class="signal-card-grid" aria-label="Key pattern signals">
        ${renderSignalCard("typing", "Typing rhythm", "Steady", "Your typing cadence is within your usual range.", "good")}
        ${renderSignalCard("mouse", "Mouse steadiness", "Steady", "Your mouse patterns look consistent with your baseline.", "good")}
        ${renderSignalCard("calendar", "Routine shape", "Watch", "Your daily routine shows some variation lately.", "watch")}
      </section>

      <section class="sharing-panel">
        <div class="circle-icon">people</div>
        <div>
          <h2>Caregiver sharing</h2>
          <p>Magic-link access</p>
          <span>Caregivers open the hosted read-only website from their emailed link.</span>
        </div>
        <div class="sharing-actions">
          <button class="primary-action" type="button" data-send-caregiver-invite>Send email</button>
          <button class="secondary-action" type="button" data-refresh-latest>Refresh</button>
        </div>
      </section>

      <div class="dashboard-content" data-dashboard-content>
        ${vector ? renderDailyFeatureMarkup(vector) : renderEmptyState("No stored vector loaded")}
      </div>

      <section class="calibration-panel">
        <div class="success-mark">✓</div>
        <div>
          <p>Calibration progress</p>
          <h2>21 usable baseline days complete</h2>
          <span>Keep going. A stronger baseline improves steadiness detection.</span>
        </div>
        <div class="progress-track" aria-label="21 of 28 baseline days complete">
          <span style="width: 75%"></span>
        </div>
        <strong>21 / 28 days</strong>
      </section>
    </section>
  `;
}

export function renderAppShellForTest(overrides: Partial<DashboardState> = {}): string {
  return renderShell({
    displayName: "there",
    currentView: "dashboard",
    theme: "dark",
    liveStats: EMPTY_LIVE_STATS,
    operationStatus: "Waiting for API data",
    ...overrides,
  });
}

/**
 * Entry point for the renderer. Shows the dashboard only once consent is granted; a
 * missing bridge (no preload) falls through to the dashboard for pure-render tests and
 * dev harnesses, where no capture is running anyway.
 */
export function renderApp(root: HTMLElement): void {
  const consentBridge = getConsentBridge();
  if (!consentBridge) {
    renderDashboard(root);
    return;
  }

  void consentBridge
    .getStatus()
    .then((decision) => {
      if (decision.status === "granted") {
        renderDashboard(root);
      } else {
        mountConsentGate(
          root,
          consentBridge,
          () => renderDashboard(root),
          decision.status === "declined",
        );
      }
    })
    .catch(() => {
      renderDashboard(root);
    });
}

function getConsentBridge(): ConsentBridge | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.cognitiveFingerprint?.consent;
}

export function renderDashboard(root: HTMLElement): void {
  const state: DashboardState = {
    displayName: getProfileDisplayName(),
    currentView: "dashboard",
    theme: getStoredTheme(),
    liveStats: EMPTY_LIVE_STATS,
    operationStatus: "Waiting for API data",
  };

  const render = (): void => {
    applyTheme(state.theme);
    root.innerHTML = renderShell(state);
    bindControls(root, state, render);
  };

  render();
  bindLiveStatsPanel((stats) => {
    state.liveStats = stats;
    updateDynamicPanels(root, state);
  });
  void loadLatestVector(state, render);
}

function renderHeroStatus(
  vector: DailyFeatureVector | undefined,
  stats: LiveStatsSnapshot,
): string {
  return `
    <span>${getLiveStatsStatusText(stats)}</span>
    <strong>${vector ? "Vector loaded" : "No vector yet"}</strong>
  `;
}

function renderShell(state: DashboardState): string {
  return `
    <main class="app-frame">
      <aside class="app-sidebar" aria-label="Dashboard sections">
        <div class="sidebar-brand">
          <p class="eyebrow">Cognitive Fingerprint</p>
          <strong>Aggregate viewer</strong>
        </div>
        ${renderSidebarNav(state.currentView)}
      </aside>

      <section class="app-main app-main-${state.currentView}">
        <header class="app-topbar" aria-labelledby="app-title">
          <div>
            <p class="eyebrow">${getViewGroup(state.currentView)}</p>
            <h1 id="app-title">${getViewTitle(state.currentView)}</h1>
          </div>
          <div class="topbar-actions">
            <button class="theme-toggle" type="button" aria-pressed="${state.theme === "dark"}" data-theme-toggle>
              <span aria-hidden="true">${state.theme === "dark" ? "&#9728;" : "&#9790;"}</span>
              <span class="sr-only">${state.theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}</span>
            </button>
            <p class="status">${getRuntimeStatusText()}</p>
          </div>
        </header>

        ${renderActiveView(state)}

        ${renderToolbar(state)}
      </section>
    </main>
  `;
}

function renderToolbar(state: DashboardState): string {
  return `
    <section class="toolbar" aria-label="Daily feature controls">
      ${
        state.currentView === "developer"
          ? '<button class="primary-action" type="button" data-flush-now>Flush now</button>'
          : ""
      }
      <button class="secondary-action" type="button" data-refresh-latest>Refresh saved data</button>
      <p class="operation-status" data-operation-status>${escapeHtml(state.operationStatus)}</p>
    </section>
  `;
}

function renderSidebarNav(activeView: ViewMode): string {
  let lastGroup = "";
  const visibleItems =
    activeView === "dashboard" ? NAV_ITEMS.filter((item) => item.group !== "Inspect") : NAV_ITEMS;

  return `
    <nav class="sidebar-nav">
      ${visibleItems
        .map((item) => {
          const groupLabel =
            item.group === lastGroup
              ? ""
              : `<p class="sidebar-group">${escapeHtml(item.group)}</p>`;
          lastGroup = item.group;
          return `
          ${groupLabel}
          <button class="sidebar-item ${activeView === item.view ? "sidebar-item-active" : ""}" type="button" data-view="${item.view}">
            ${escapeHtml(item.label)}
          </button>
        `;
        })
        .join("")}
    </nav>
  `;
}

function renderActiveView(state: DashboardState): string {
  if (state.currentView === "history") {
    return `
      <section class="panel history-panel" aria-labelledby="history-raw-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Local history</p>
            <h2 id="history-raw-title">History raw data</h2>
          </div>
          <p class="panel-note">Local sample daily vectors, not database values</p>
        </div>
        ${renderHistoryRawData(HISTORY_VECTORS)}
      </section>
    `;
  }

  if (state.currentView === "rules") {
    return renderDetectionRulesView();
  }

  if (state.currentView === "developer") {
    return renderDeveloperView(state);
  }

  return renderUserDashboardMarkup(state.latestVector, state.liveStats, state.displayName);
}

function renderDeveloperView(state: DashboardState): string {
  return `
    <section class="developer-layout">
      <section class="panel live-stats" aria-labelledby="live-stats-title" data-live-stats-panel>
        ${renderLiveStatsMarkup(state.liveStats)}
      </section>
      <div class="dashboard-content" data-dashboard-content>
        ${state.latestVector ? renderDailyFeatureMarkup(state.latestVector) : renderEmptyState("No stored vector loaded")}
      </div>
    </section>
  `;
}

function bindControls(root: HTMLElement, state: DashboardState, render: () => void): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-view]")) {
    button.addEventListener("click", () => {
      const view = button.dataset.view;
      if (isViewMode(view)) {
        state.currentView = view;
        state.operationStatus = `Showing ${getViewTitle(view).toLowerCase()}`;
        render();
      }
    });
  }

  const bridge = getDailyFeatureBridge();
  const consentBridge = getConsentBridge();
  const flushButton = root.querySelector<HTMLButtonElement>("[data-flush-now]");
  const refreshButtons = root.querySelectorAll<HTMLButtonElement>("[data-refresh-latest]");
  const caregiverInviteButton = root.querySelector<HTMLButtonElement>(
    "[data-send-caregiver-invite]",
  );
  const themeButton = root.querySelector<HTMLButtonElement>("[data-theme-toggle]");

  themeButton?.addEventListener("click", () => {
    state.theme = getNextTheme(state.theme);
    storeTheme(state.theme);
    render();
  });

  flushButton?.addEventListener("click", () => {
    void (async () => {
      state.operationStatus = "Saving today's summary";
      render();
      try {
        await bridge?.flushNow();
        await loadLatestVector(state, render);
      } catch (error) {
        state.operationStatus = formatOperationError("Save unavailable", error);
        render();
      }
    })();
  });

  for (const refreshButton of refreshButtons) {
    refreshButton.addEventListener("click", () => {
      void loadLatestVector(state, render);
    });
  }

  caregiverInviteButton?.addEventListener("click", () => {
    void (async () => {
      state.operationStatus = "Sending caregiver email";
      render();
      try {
        const invite = await consentBridge?.sendCaregiverInvite();
        state.operationStatus = invite?.accepted
          ? "Caregiver magic-link email sent"
          : (invite?.error ?? "Caregiver email unavailable");
      } catch (error) {
        state.operationStatus = formatOperationError("Caregiver email failed", error);
      }
      render();
    })();
  });
}

function updateDynamicPanels(root: HTMLElement, state: DashboardState): void {
  const heroStatus = root.querySelector<HTMLElement>("[data-hero-status]");
  if (heroStatus) {
    heroStatus.innerHTML = renderHeroStatus(state.latestVector, state.liveStats);
  }

  const liveStatsPanel = root.querySelector<HTMLElement>("[data-live-stats-panel]");
  if (liveStatsPanel) {
    liveStatsPanel.innerHTML = renderLiveStatsMarkup(state.liveStats);
  }
}

async function loadLatestVector(state: DashboardState, render: () => void): Promise<void> {
  const bridge = getDailyFeatureBridge();
  if (!bridge) {
    return;
  }

  state.operationStatus = "Loading saved data";
  render();

  try {
    const readback = await bridge.fetchLatestDailyFeature();
    state.latestVector = readback.daily_feature;
    state.operationStatus = "Saved data loaded";
  } catch {
    state.latestVector = undefined;
    state.operationStatus = "No saved summary yet";
  }

  render();
}

function renderVectorMetadata(vector: DailyFeatureVector): string {
  return renderKeyValueTable("Vector metadata", [
    ["user_id", vector.user_id],
    ["device_id", vector.device_id],
    ["date", vector.date],
    ["schema_version", vector.schema_version],
  ]);
}

function renderQuality(vector: DailyFeatureVector): string {
  return renderKeyValueTable(
    "Quality",
    Object.entries(vector.quality).map(([key, value]) => [key, String(value)]),
  );
}

function renderFeatureGroups(vector: DailyFeatureVector): string {
  const groups = Object.entries(vector.feature_groups);
  if (groups.length === 0) {
    return renderEmptyState("No feature groups returned");
  }

  return `
    <div class="raw-group-grid">
      ${groups
        .map(
          ([groupName, values]) => `
            <article class="raw-card">
              <h3>${escapeHtml(groupName)}</h3>
              ${renderRawRows(values)}
            </article>
          `,
        )
        .join("")}
    </div>
  `;
}

function renderRawRows(values: Record<string, number>): string {
  const rows = Object.entries(values);
  if (rows.length === 0) {
    return `<p class="empty-inline">No fields</p>`;
  }

  return `
    <dl class="raw-list">
      ${rows
        .map(
          ([key, value]) => `
            <div class="raw-row">
              <dt>${escapeHtml(key)}</dt>
              <dd>${formatRawNumber(value)}</dd>
            </div>
          `,
        )
        .join("")}
    </dl>
  `;
}

function renderKeyValueTable(title: string, rows: Array<[string, string]>): string {
  return `
    <article class="raw-card raw-card-wide">
      <h3>${escapeHtml(title)}</h3>
      <dl class="raw-list">
        ${rows
          .map(
            ([key, value]) => `
              <div class="raw-row">
                <dt>${escapeHtml(key)}</dt>
                <dd>${escapeHtml(value)}</dd>
              </div>
            `,
          )
          .join("")}
      </dl>
    </article>
  `;
}

export function renderDetectionRulesView(): string {
  return `
    <section class="rules-layout" aria-labelledby="detection-rules-title">
      <section class="panel">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Detection engine</p>
            <h2 id="detection-rules-title">Benchmark and alert rules</h2>
          </div>
          <p class="panel-note">${DETECTION_CONFIG_REFERENCE}</p>
        </div>
        <div class="rules-summary-grid">
          ${renderRuleCard("Baseline", [
            ["baseline_usable_days", DETECTION_RULES.baseline.baselineUsableDays],
            ["sd_floor", DETECTION_RULES.baseline.sdFloor],
            ["covariance_shrinkage", DETECTION_RULES.baseline.covarianceShrinkage],
          ])}
          ${renderRuleCard("CUSUM thresholds", [
            ["allowance_k", DETECTION_RULES.cusum.allowanceK],
            ["h_feature", DETECTION_RULES.cusum.featureThreshold],
            ["h_composite", DETECTION_RULES.cusum.compositeThreshold],
          ])}
          ${renderRuleCard("Tier escalation", [
            ["group_alarm_min_metrics", DETECTION_RULES.tiers.groupAlarmMinMetrics],
            ["tier1_sustain_days", DETECTION_RULES.tiers.tier1SustainDays],
            ["tier2_min_groups", DETECTION_RULES.tiers.tier2MinGroups],
            ["tier2_sustain_days", DETECTION_RULES.tiers.tier2SustainDays],
          ])}
          ${renderRuleCard("Recovery reset", [
            ["recovery_band", DETECTION_RULES.recovery.recoveryBand],
            ["recovery_days", DETECTION_RULES.recovery.recoveryDays],
          ])}
        </div>
      </section>

      <section class="panel">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Alert gate</p>
            <h2>When an alert can be scheduled</h2>
          </div>
          <p class="panel-note">${DETECTION_ALERT_REFERENCE}</p>
        </div>
        <div class="alert-rule-flow">
          ${renderFlowStep("1", "Daily vector is usable and compared with the user's own baseline.")}
          ${renderFlowStep("2", "Composite CUSUM and per-feature CUSUM levels cross configured thresholds.")}
          ${renderFlowStep("3", "Tier 2 requires at least two eligible drifting groups; usage alone does not confirm it.")}
          ${renderFlowStep("4", "Caregiver alert is scheduled only for Tier 2 with caregiver mapping and consent.")}
        </div>
      </section>

      <section class="panel">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Feature groups</p>
            <h2>Signals that count toward Tier 2</h2>
          </div>
        </div>
        <div class="feature-group-grid">
          ${DETECTION_RULES.featureGroups
            .map(
              (featureGroup) => `
                <article class="raw-card">
                  <h3>${escapeHtml(featureGroup.group)}</h3>
                  <p class="rule-card-value">${featureGroup.countsTowardTier2 ? "Counts toward multi-signal confirmation" : "Visible in score, not Tier 2 confirmation alone"}</p>
                </article>
              `,
            )
            .join("")}
        </div>
      </section>

      <section class="panel">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Metric directions</p>
            <h2>Configured raw fields</h2>
          </div>
          <p class="panel-note">${DETECTION_RULES.metrics.length} metrics</p>
        </div>
        <div class="table-scroll">
          <table class="raw-table rules-table">
            <thead>
              <tr>
                <th>group</th>
                <th>metric</th>
                <th>direction</th>
                <th>source_tag</th>
              </tr>
            </thead>
            <tbody>
              ${DETECTION_RULES.metrics
                .map(
                  ([group, metric, direction, sourceTag]) => `
                    <tr>
                      <td>${escapeHtml(group)}</td>
                      <td>${escapeHtml(metric)}</td>
                      <td>${escapeHtml(direction)}</td>
                      <td>${escapeHtml(sourceTag)}</td>
                    </tr>
                  `,
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  `;
}

function renderRuleCard(title: string, rows: Array<[string, number]>): string {
  return `
    <article class="raw-card rule-card">
      <h3>${escapeHtml(title)}</h3>
      <dl class="raw-list">
        ${rows
          .map(
            ([key, value]) => `
              <div class="raw-row">
                <dt>${escapeHtml(key)}</dt>
                <dd>${formatRawNumber(value)}</dd>
              </div>
            `,
          )
          .join("")}
      </dl>
    </article>
  `;
}

function renderFlowStep(index: string, text: string): string {
  return `
    <article class="flow-step">
      <strong>${escapeHtml(index)}</strong>
      <p>${escapeHtml(text)}</p>
    </article>
  `;
}

function renderHistoryRawData(
  vectors: readonly DailyFeatureVector[],
  density: "compact" | "full" = "full",
): string {
  const rows = vectors.map(flattenDailyFeatureVector);
  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));

  return `
    <div class="history-raw-scroll history-raw-scroll-${density}">
      <div class="history-graph-grid" aria-label="Raw history graphs">
        ${HISTORY_GRAPH_FIELDS.map((fieldName) => renderRawHistoryGraph(fieldName, vectors)).join("")}
      </div>
      <div class="table-scroll">
        <table class="raw-table">
          <thead>
            <tr>
              ${columns.map((column) => `<th>${escapeHtml(column)}</th>`).join("")}
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (row) => `
                  <tr>
                    ${columns.map((column) => `<td>${escapeHtml(row[column] ?? "")}</td>`).join("")}
                  </tr>
                `,
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderRawHistoryGraph(
  fieldName: (typeof HISTORY_GRAPH_FIELDS)[number],
  vectors: readonly DailyFeatureVector[],
): string {
  const points = vectors
    .map((vector) => ({
      date: vector.date,
      value: getHistoryFieldNumber(vector, fieldName),
    }))
    .filter((point): point is { date: string; value: number } => point.value !== null);

  if (points.length === 0) {
    return `
      <article class="history-graph-card">
        <h3>${escapeHtml(fieldName)}</h3>
        <p class="empty-inline">No numeric values</p>
      </article>
    `;
  }

  const width = 300;
  const height = 132;
  const paddingLeft = 38;
  const paddingRight = 14;
  const paddingTop = 16;
  const paddingBottom = 28;
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;
  const values = points.map((point) => point.value);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const valueRange = maxValue - minValue || 1;
  const xForIndex = (index: number): number =>
    paddingLeft + (chartWidth * index) / Math.max(1, points.length - 1);
  const yForValue = (value: number): number =>
    paddingTop + chartHeight * (1 - (value - minValue) / valueRange);
  const linePoints = points
    .map((point, index) => `${xForIndex(index)},${yForValue(point.value)}`)
    .join(" ");
  const firstPoint = points[0];
  const lastPoint = points.at(-1);

  return `
    <article class="history-graph-card">
      <div class="history-graph-heading">
        <h3>${escapeHtml(fieldName)}</h3>
        <p>${formatRawNumber(minValue)} to ${formatRawNumber(maxValue)}</p>
      </div>
      <svg class="raw-history-graph" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(fieldName)} raw values over time">
        <line class="raw-history-axis" x1="${paddingLeft}" y1="${paddingTop}" x2="${paddingLeft}" y2="${height - paddingBottom}"></line>
        <line class="raw-history-axis" x1="${paddingLeft}" y1="${height - paddingBottom}" x2="${width - paddingRight}" y2="${height - paddingBottom}"></line>
        <text class="raw-history-axis-label" x="6" y="${paddingTop + 4}">${formatRawNumber(maxValue)}</text>
        <text class="raw-history-axis-label" x="6" y="${height - paddingBottom + 4}">${formatRawNumber(minValue)}</text>
        <polyline class="raw-history-line" points="${linePoints}"></polyline>
        ${points
          .map(
            (point, index) => `
              <g class="raw-history-point" tabindex="0" aria-label="${escapeHtml(fieldName)} ${formatRawNumber(point.value)} on ${escapeHtml(point.date)}">
                <title>${escapeHtml(`${fieldName}: ${formatRawNumber(point.value)} on ${point.date}`)}</title>
                <circle class="raw-history-hit-area" cx="${xForIndex(index)}" cy="${yForValue(point.value)}" r="9"></circle>
                <circle class="raw-history-dot" cx="${xForIndex(index)}" cy="${yForValue(point.value)}" r="3"></circle>
              </g>
            `,
          )
          .join("")}
        ${
          firstPoint
            ? `<text class="raw-history-date-label" x="${paddingLeft}" y="${height - 8}">${escapeHtml(formatShortDate(firstPoint.date))}</text>`
            : ""
        }
        ${
          lastPoint
            ? `<text class="raw-history-date-label" x="${width - paddingRight}" y="${height - 8}" text-anchor="end">${escapeHtml(formatShortDate(lastPoint.date))}</text>`
            : ""
        }
      </svg>
    </article>
  `;
}

function getHistoryFieldNumber(
  vector: DailyFeatureVector,
  fieldName: (typeof HISTORY_GRAPH_FIELDS)[number],
): number | null {
  if (fieldName === "quality.session_count") {
    return vector.quality.session_count;
  }

  const [groupName, metricName] = fieldName.split(".");
  const value = vector.feature_groups[groupName]?.[metricName];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function flattenDailyFeatureVector(vector: DailyFeatureVector): Record<string, string> {
  const row: Record<string, string> = {
    user_id: vector.user_id,
    device_id: vector.device_id,
    date: vector.date,
    schema_version: vector.schema_version,
    "quality.usable_day": String(vector.quality.usable_day),
    "quality.session_count": String(vector.quality.session_count),
    "quality.source": vector.quality.source,
  };

  for (const [groupName, values] of Object.entries(vector.feature_groups)) {
    for (const [fieldName, value] of Object.entries(values)) {
      row[`${groupName}.${fieldName}`] = formatRawNumber(value);
    }
  }

  return row;
}

function renderLiveMetric(label: string, value: string): string {
  return `
    <article class="live-metric">
      <p>${escapeHtml(label)}</p>
      <strong>${escapeHtml(value)}</strong>
    </article>
  `;
}

function renderSignalCard(
  icon: string,
  title: string,
  status: string,
  description: string,
  tone: "good" | "watch",
): string {
  return `
    <article class="signal-card signal-card-${tone}">
      <div class="signal-icon">${escapeHtml(icon)}</div>
      <div>
        <h2>${escapeHtml(title)}</h2>
        <strong>${escapeHtml(status)}</strong>
        ${description ? `<p>${escapeHtml(description)}</p>` : ""}
      </div>
      ${renderSparkline(tone)}
    </article>
  `;
}

function renderSparkline(tone: "good" | "watch"): string {
  const values =
    tone === "good" ? [44, 45, 43, 44, 42, 45, 43, 44] : [42, 43, 41, 42, 39, 40, 44, 46];
  const points = values.map((value, index) => `${index * 14},${58 - value}`).join(" ");

  return `
    <svg class="sparkline" viewBox="0 0 98 24" aria-hidden="true">
      <polyline points="${points}"></polyline>
    </svg>
  `;
}

function renderSteadinessChart(
  values: readonly number[],
  label: string,
  axisLabels: readonly [string, string, string],
): string {
  const width = 720;
  const height = 190;
  const paddingLeft = 62;
  const paddingRight = 20;
  const paddingTop = 28;
  const paddingBottom = 34;
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;
  const minValue = 20;
  const maxValue = 80;
  const xForIndex = (index: number): number =>
    paddingLeft + (chartWidth * index) / Math.max(1, values.length - 1);
  const yForValue = (value: number): number =>
    paddingTop + chartHeight * (1 - (value - minValue) / (maxValue - minValue));
  const linePoints = values
    .map((value, index) => `${xForIndex(index)},${yForValue(value)}`)
    .join(" ");

  return `
    <figure class="steadiness-chart">
      <figcaption>${escapeHtml(label)}</figcaption>
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(label)}">
        <line class="chart-band" x1="${paddingLeft}" x2="${width - paddingRight}" y1="${yForValue(60)}" y2="${yForValue(60)}"></line>
        <line class="chart-band" x1="${paddingLeft}" x2="${width - paddingRight}" y1="${yForValue(40)}" y2="${yForValue(40)}"></line>
        <text x="8" y="${yForValue(72)}">${escapeHtml(axisLabels[0])}</text>
        <text x="8" y="${yForValue(50)}">${escapeHtml(axisLabels[1])}</text>
        <text x="8" y="${yForValue(28)}">${escapeHtml(axisLabels[2])}</text>
        <polyline class="steadiness-line" points="${linePoints}"></polyline>
        <text class="date-label" x="${paddingLeft}" y="${height - 8}">Mar 20</text>
        <text class="date-label" x="${paddingLeft + chartWidth * 0.28}" y="${height - 8}">Apr 9</text>
        <text class="date-label" x="${paddingLeft + chartWidth * 0.58}" y="${height - 8}">Apr 29</text>
        <text class="date-label" x="${width - paddingRight}" y="${height - 8}" text-anchor="end">May 18</text>
      </svg>
    </figure>
  `;
}

function getProfileDisplayName(): string {
  if (typeof window === "undefined") {
    return "there";
  }

  return window.cognitiveFingerprint?.profile?.displayName ?? "there";
}

function getStoredTheme(): ThemeMode {
  if (typeof window === "undefined") {
    return "light";
  }

  return window.localStorage.getItem("cognitive-fingerprint-theme") === "light" ? "light" : "dark";
}

function storeTheme(theme: ThemeMode): void {
  if (typeof window !== "undefined") {
    window.localStorage.setItem("cognitive-fingerprint-theme", theme);
  }
}

function applyTheme(theme: ThemeMode): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
}

function getDailyFeatureBridge(): DailyFeatureBridge | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.cognitiveFingerprint?.dailyFeatures;
}

function bindLiveStatsPanel(listener: (stats: LiveStatsSnapshot) => void): void {
  const bridge = getLiveStatsBridge();
  if (!bridge) {
    return;
  }

  const fetchSnapshot = (): void => {
    void bridge
      .fetchCurrentLiveStats()
      .then(listener)
      .catch(() => listener(EMPTY_LIVE_STATS));
  };

  fetchSnapshot();
  window.setInterval(fetchSnapshot, 1_000);
  bridge.onLiveStatsUpdate(listener);
}

function getLiveStatsBridge(): LiveStatsBridge | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.cognitiveFingerprint?.liveStats;
}

function isViewMode(view: string | undefined): view is ViewMode {
  return view === "dashboard" || view === "history" || view === "rules" || view === "developer";
}

function getViewTitle(view: ViewMode): string {
  if (view === "history") {
    return "History";
  }
  if (view === "rules") {
    return "Detection rules";
  }
  if (view === "developer") {
    return "Developer data";
  }
  return "Dashboard";
}

function getViewGroup(view: ViewMode): string {
  return NAV_ITEMS.find((item) => item.view === view)?.group ?? "Observe";
}

function formatMetricValue(value: number | undefined, unit: string): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "n/a";
  }

  const formatted = formatRawNumber(value);
  return unit ? `${formatted} ${escapeHtml(unit)}` : formatted;
}

function formatNullableMetricValue(value: number | null, unit: string): string {
  return value === null ? "n/a" : formatMetricValue(value, unit);
}

function formatRawNumber(value: number): string {
  return Number.isInteger(value) ? value.toString() : value.toFixed(3).replace(/\.?0+$/, "");
}

function formatTimestamp(timestamp: number | null): string {
  return timestamp === null ? "n/a" : new Date(timestamp).toISOString();
}

function formatReadableDate(date: string): string {
  const parsed = new Date(`${date}T09:15:00`);
  if (Number.isNaN(parsed.getTime())) {
    return date;
  }

  return `${parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  })} at 9:15 AM`;
}

function formatShortDate(date: string): string {
  const [, month, day] = date.split("-");
  return month && day ? `${month}/${day}` : date;
}

function getLiveStatsStatusText(stats: LiveStatsSnapshot): string {
  if (stats.captureStatus === "failed") {
    return "Tracking unavailable";
  }

  if (stats.captureStatus === "starting") {
    return "Starting tracker";
  }

  return stats.updatedAt === null ? "Waiting for activity" : "Updating live";
}

function formatOperationError(prefix: string, error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  return message ? `${prefix}: ${message}` : prefix;
}

function renderEmptyState(message: string): string {
  return `<section class="empty-state"><p>${escapeHtml(message)}</p></section>`;
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
