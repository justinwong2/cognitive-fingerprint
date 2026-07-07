import type {
  DailyFeatureReadback,
  DailyFeatureVector,
  DashboardGroup,
  DashboardModel,
  SteadinessPoint,
} from "../sync/dailyFeatureClient";
import { type ConsentBridge, mountConsentGate } from "./consent";

export const desktopRendererToolingStatus = "ready" as const;

type ViewMode = "dashboard" | "history" | "rules" | "developer";
type ThemeMode = "light" | "dark";
export type HistoryRange = "month" | "year" | "all";

interface DailyFeatureBridge {
  flushNow: () => Promise<unknown>;
  uploadTodayDailyFeature?: () => Promise<unknown>;
  fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
  fetchDashboard?: () => Promise<DashboardModel>;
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
  dashboard?: DashboardModel;
  historyRange: HistoryRange;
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

// Mirror of api/config/detection.yaml (frozen at the M3-rework Checkpoint 3,
// drift-detector-v2). Keep aligned whenever that file changes.
const DETECTION_RULES = {
  baseline: {
    baselineUsableDays: 42,
    sdFloor: 0.001,
    covarianceShrinkage: 0.9,
  },
  cusum: {
    allowanceK: 0.6,
    featureThreshold: 12,
    compositeThreshold: 12,
  },
  tiers: {
    groupAlarmMinMetrics: 2,
    tier1SustainDays: 1,
    tier2MinGroups: 3,
    tier2SustainDays: 3,
  },
  recovery: {
    recoveryBand: 1.5,
    recoveryDays: 7,
  },
  featureGroups: [
    { group: "keystroke", countsTowardTier2: true },
    { group: "mouse", countsTowardTier2: true },
    { group: "linguistic", countsTowardTier2: true },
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
    ["linguistic", "idea_density_per_10_words", "lower_worse", "researched"],
    ["linguistic", "mattr", "lower_worse", "researched"],
    ["linguistic", "pronoun_noun_ratio", "higher_worse", "researched"],
    ["linguistic", "mean_sentence_length_words", "lower_worse", "researched"],
    ["linguistic", "self_correction_rate_per_100_words", "higher_worse", "design-doc"],
    ["linguistic", "semantic_coherence_global", "lower_worse", "researched"],
  ],
} as const;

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
  dashboard?: DashboardModel,
): string {
  return `
    <section class="user-view" aria-labelledby="dashboard-title">
      <p class="sr-only">User view for ${escapeHtml(displayName)}</p>
      <section class="panel live-stats user-live-stats" aria-labelledby="live-stats-title" data-live-stats-panel>
        ${renderLiveStatsMarkup(stats)}
      </section>

      ${renderSteadinessSectionMarkup(vector, dashboard)}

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
      ${dashboard ? "" : renderPlaceholderCalibrationMarkup()}
    </section>
  `;
}

/**
 * The steadiness area of the user dashboard: the real shared-model data once
 * `GET /v1/users/{user_id}/dashboard` has loaded, the calibrating banner while the
 * baseline is still being learned (no tier or drift language), and the static
 * placeholder view while waiting for the API.
 */
function renderSteadinessSectionMarkup(
  vector: DailyFeatureVector | undefined,
  dashboard: DashboardModel | undefined,
): string {
  if (!dashboard) {
    return renderPlaceholderSteadinessMarkup(vector);
  }

  if (dashboard.calibrating) {
    return renderCalibratingBannerMarkup(dashboard);
  }

  const status = dashboard.status;
  const disclosure = dashboard.caregiver_disclosure;
  return `
      <section class="steady-panel" aria-labelledby="dashboard-title">
        <div class="steady-heading">
          <div>
            <p class="eyebrow">Overall steadiness</p>
            <h1 id="dashboard-title">${status ? escapeHtml(status.headline) : "No trend to show yet."}</h1>
            ${status ? `<p>${escapeHtml(status.detail)}</p>` : ""}
          </div>
          <div class="updated-block">
            <span>Last updated</span>
            <strong>${vector ? escapeHtml(formatReadableDate(vector.date)) : "Waiting for saved data"}</strong>
          </div>
        </div>
        ${renderSteadinessTrendMarkup(dashboard.overall_steadiness.slice(-60))}
        ${renderGroupChipsMarkup(dashboard.groups)}
        ${
          disclosure.shared && disclosure.display_name
            ? `<p class="disclosure-note">Shared with ${escapeHtml(disclosure.display_name)}, as you set up.</p>`
            : ""
        }
      </section>

      ${renderSignalCardGridMarkup(dashboard.groups)}
  `;
}

const SIGNAL_CARD_ICONS: Record<string, string> = {
  keystroke: "typing",
  mouse: "mouse",
  linguistic: "writing",
};

function renderSignalCardGridMarkup(groups: readonly DashboardGroup[]): string {
  const cards = groups.flatMap((group) => {
    const icon = SIGNAL_CARD_ICONS[group.key];
    if (!icon) {
      return [];
    }
    return [
      renderSignalCard(
        icon,
        group.label,
        group.drifting ? "Watch" : "Steady",
        group.drifting
          ? "This pattern has looked different from your usual baseline lately."
          : "This pattern is within your usual range.",
        group.drifting ? "watch" : "good",
        false,
      ),
    ];
  });

  return `
      <section class="signal-card-grid" aria-label="Key pattern signals">
        ${cards.join("")}
      </section>
  `;
}

/** Static placeholder shown until the dashboard model loads; carries no real data. */
function renderPlaceholderSteadinessMarkup(vector: DailyFeatureVector | undefined): string {
  return `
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
  `;
}

function renderPlaceholderCalibrationMarkup(): string {
  return `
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
  `;
}

export function renderAppShellForTest(overrides: Partial<DashboardState> = {}): string {
  return renderShell({
    displayName: "there",
    currentView: "dashboard",
    theme: "dark",
    historyRange: "all",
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
    historyRange: "all",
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
  void loadDashboard(state, render);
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
    return renderHistoryView(state.dashboard, state.historyRange);
  }

  if (state.currentView === "rules") {
    return renderDetectionRulesView();
  }

  if (state.currentView === "developer") {
    return renderDeveloperView(state);
  }

  return renderUserDashboardMarkup(
    state.latestVector,
    state.liveStats,
    state.displayName,
    state.dashboard,
  );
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
      void loadDashboard(state, render);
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

  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-range]")) {
    button.addEventListener("click", () => {
      const range = button.dataset.range;
      if (isHistoryRange(range)) {
        state.historyRange = range;
        render();
      }
    });
  }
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

async function loadDashboard(state: DashboardState, render: () => void): Promise<void> {
  const bridge = getDailyFeatureBridge();
  if (!bridge?.fetchDashboard) {
    return;
  }

  try {
    state.dashboard = await bridge.fetchDashboard();
  } catch {
    // A missing history (404) or unreachable API renders the waiting state.
    state.dashboard = undefined;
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
          ${renderFlowStep("3", "Tier 2 requires all three eligible groups (keystroke, mouse, linguistic) to drift together for three days; usage alone never confirms it.")}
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

const HISTORY_RANGE_OPTIONS: readonly { range: HistoryRange; label: string; days: number }[] = [
  { range: "month", label: "Last month", days: 31 },
  { range: "year", label: "Last year", days: 366 },
  { range: "all", label: "All time", days: Number.POSITIVE_INFINITY },
] as const;

function isHistoryRange(value: string | undefined): value is HistoryRange {
  return value === "month" || value === "year" || value === "all";
}

/** Window the steadiness series client-side; the endpoint returns full history. */
export function windowSteadinessPoints(
  points: readonly SteadinessPoint[],
  range: HistoryRange,
): SteadinessPoint[] {
  const lastPoint = points.at(-1);
  const option = HISTORY_RANGE_OPTIONS.find((candidate) => candidate.range === range);
  if (!lastPoint || !option || !Number.isFinite(option.days)) {
    return [...points];
  }

  const cutoff = Date.parse(`${lastPoint.date}T00:00:00Z`) - option.days * 86_400_000;
  return points.filter((point) => Date.parse(`${point.date}T00:00:00Z`) >= cutoff);
}

export function renderHistoryView(
  dashboard: DashboardModel | undefined,
  range: HistoryRange,
): string {
  if (!dashboard) {
    return `
      <section class="panel history-panel" aria-labelledby="history-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Your trend</p>
            <h2 id="history-title">Overall steadiness</h2>
          </div>
        </div>
        ${renderEmptyState("No history yet. Once daily summaries are stored, your trend appears here.")}
      </section>
    `;
  }

  if (dashboard.calibrating) {
    return renderCalibratingBannerMarkup(dashboard);
  }

  const points = windowSteadinessPoints(dashboard.overall_steadiness, range);
  return `
    <section class="panel history-panel" aria-labelledby="history-title">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Your trend</p>
          <h2 id="history-title">Overall steadiness</h2>
        </div>
        ${renderRangeFilterMarkup(range)}
      </div>
      <p class="panel-note">Distance from your usual pattern, day by day. Higher means more change; gaps are days without enough activity.</p>
      ${renderSteadinessTrendMarkup(points)}
    </section>
  `;
}

function renderRangeFilterMarkup(active: HistoryRange): string {
  return `
    <div class="range-filter" role="group" aria-label="History range">
      ${HISTORY_RANGE_OPTIONS.map(
        (option) => `
          <button
            class="range-option ${option.range === active ? "range-option-active" : ""}"
            type="button"
            aria-pressed="${option.range === active}"
            data-range="${option.range}"
          >${escapeHtml(option.label)}</button>
        `,
      ).join("")}
    </div>
  `;
}

function renderSteadinessTrendMarkup(points: readonly SteadinessPoint[]): string {
  const scoredValues = points.flatMap((point) =>
    point.composite_z === null ? [] : [point.composite_z],
  );
  if (scoredValues.length === 0) {
    return renderEmptyState("No scored days in this range yet.");
  }

  const width = 640;
  const height = 240;
  const paddingLeft = 52;
  const paddingRight = 16;
  const paddingTop = 18;
  const paddingBottom = 34;
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;
  const minValue = Math.min(-1, ...scoredValues);
  const maxValue = Math.max(1, ...scoredValues);
  const valueRange = maxValue - minValue || 1;
  const xForIndex = (index: number): number =>
    round2(paddingLeft + (chartWidth * index) / Math.max(1, points.length - 1));
  const yForValue = (value: number): number =>
    round2(paddingTop + chartHeight * (1 - (value - minValue) / valueRange));

  // Consecutive scored days form line segments; unscored days break the line.
  const segments: string[] = [];
  let segment: string[] = [];
  points.forEach((point, index) => {
    if (point.composite_z === null) {
      if (segment.length > 1) {
        segments.push(segment.join(" "));
      }
      segment = [];
      return;
    }
    segment.push(`${xForIndex(index)},${yForValue(point.composite_z)}`);
  });
  if (segment.length > 1) {
    segments.push(segment.join(" "));
  }

  const dots = points
    .map((point, index) => {
      if (point.composite_z === null) {
        return "";
      }
      return `
        <circle class="steadiness-dot tier-${point.tier}" cx="${xForIndex(index)}" cy="${yForValue(point.composite_z)}" r="2.5">
          <title>${escapeHtml(`${point.date}: ${formatRawNumber(point.composite_z)} from your usual`)}</title>
        </circle>
      `;
    })
    .join("");

  const usualY = yForValue(0);
  const bandTop = yForValue(1);
  const bandHeight = round2(yForValue(-1) - bandTop);

  return `
    <svg class="steadiness-trend" viewBox="0 0 ${width} ${height}" role="img" aria-label="Overall steadiness: distance from your usual pattern over time">
      <rect class="steadiness-band" x="${paddingLeft}" y="${bandTop}" width="${chartWidth}" height="${bandHeight}"></rect>
      <line class="steadiness-usual" x1="${paddingLeft}" y1="${usualY}" x2="${width - paddingRight}" y2="${usualY}"></line>
      <text class="steadiness-axis-label" x="6" y="${paddingTop + 4}">more change</text>
      <text class="steadiness-axis-label" x="6" y="${usualY + 4}">your usual</text>
      ${segments
        .map((linePoints) => `<polyline class="steadiness-line" points="${linePoints}"></polyline>`)
        .join("")}
      ${dots}
      ${renderSteadinessTicks(points, xForIndex, height, paddingBottom)}
    </svg>
  `;
}

function renderSteadinessTicks(
  points: readonly SteadinessPoint[],
  xForIndex: (index: number) => number,
  height: number,
  paddingBottom: number,
): string {
  const y = height - paddingBottom + 16;
  const labels: Array<{ index: number; label: string }> = [];
  if (points.length <= 45) {
    // Daily resolution: one tick a week.
    for (let index = 0; index < points.length; index += 7) {
      const point = points[index];
      if (point) {
        labels.push({ index, label: formatShortDate(point.date) });
      }
    }
  } else {
    // Wide ranges: one tick per month boundary.
    let lastMonth = "";
    points.forEach((point, index) => {
      const month = point.date.slice(0, 7);
      if (month !== lastMonth) {
        labels.push({ index, label: month });
        lastMonth = month;
      }
    });
  }

  return labels
    .map(
      ({ index, label }) => `
        <text class="steadiness-tick" x="${xForIndex(index)}" y="${y}" text-anchor="middle">${escapeHtml(label)}</text>
      `,
    )
    .join("");
}

function renderGroupChipsMarkup(groups: readonly DashboardGroup[]): string {
  return `
    <ul class="group-chip-row" aria-label="Signal groups">
      ${groups
        .map((group) => {
          const stateClass = group.drifting ? "group-chip-drifting" : "group-chip-steady";
          const mutedClass = group.key === "usage" ? " group-chip-muted" : "";
          return `
            <li class="group-chip ${stateClass}${mutedClass}">
              <span class="group-chip-label">${escapeHtml(group.label)}</span>
              <span class="group-chip-state">${group.drifting ? "Drifting" : "Steady"}</span>
            </li>
          `;
        })
        .join("")}
    </ul>
  `;
}

function renderCalibratingBannerMarkup(dashboard: DashboardModel): string {
  const total = dashboard.baseline_usable_days;
  const day = Math.min(dashboard.usable_day_count, total);
  const percent = total > 0 ? Math.round((day / total) * 100) : 0;
  return `
    <section class="panel calibrating-banner" aria-labelledby="calibrating-title">
      <p class="eyebrow">Getting to know you</p>
      <h2 id="calibrating-title">Learning your rhythm — day ${day} of ${total}</h2>
      <p class="status-detail">Your personal baseline is still being learned from your own activity. Trends appear once enough usable days are collected.</p>
      <div class="calibrating-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${day}">
        <div class="calibrating-progress-fill" style="width: ${percent}%"></div>
      </div>
    </section>
  `;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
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
  withSparkline = true,
): string {
  return `
    <article class="signal-card signal-card-${tone}">
      <div class="signal-icon">${escapeHtml(icon)}</div>
      <div>
        <h2>${escapeHtml(title)}</h2>
        <strong>${escapeHtml(status)}</strong>
        ${description ? `<p>${escapeHtml(description)}</p>` : ""}
      </div>
      ${withSparkline ? renderSparkline(tone) : ""}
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
