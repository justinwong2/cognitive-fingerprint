import type { DailyFeatureReadback, DailyFeatureVector } from "../sync/dailyFeatureClient";

export const desktopRendererToolingStatus = "ready" as const;

type ViewMode = "overview" | "developer";
type FeatureTone = "steady" | "watching" | "waiting";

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

interface FeatureSummary {
  label: string;
  score: number;
  description: string;
  tone: FeatureTone;
}

interface DashboardState {
  displayName: string;
  currentView: ViewMode;
  latestVector?: DailyFeatureVector;
  liveStats: LiveStatsSnapshot;
  operationStatus: string;
}

declare global {
  interface Window {
    cognitiveFingerprint?: {
      status: "ready";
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

export function getRuntimeStatusText(): string {
  return "Tracking locally";
}

export function renderDailyFeatureMarkup(vector: DailyFeatureVector): string {
  const keystroke = vector.feature_groups.keystroke ?? {};
  const mouse = vector.feature_groups.mouse ?? {};
  const usage = vector.feature_groups.usage ?? {};

  return `
    <section class="latest-vector" aria-labelledby="latest-vector-title">
      <div class="section-heading">
        <p class="eyebrow">Stored daily vector</p>
        <h2 id="latest-vector-title">${escapeHtml(vector.date)}</h2>
      </div>
      <div class="metric-grid">
        ${renderMetricGroup("Typing rhythm", [
          ["Flight median", keystroke.flight_time_median_ms, "ms"],
          ["Hold median", keystroke.hold_time_median_ms, "ms"],
          ["Typing speed", keystroke.typing_speed_keys_per_min, "keys/min"],
        ])}
        ${renderMetricGroup("Mouse steadiness", [
          ["Speed mean", mouse.movement_speed_mean, "px/s"],
          ["Speed variability", mouse.movement_speed_variability, "px/s"],
          ["Path efficiency", mouse.path_efficiency, ""],
          ["Pause count", mouse.pause_count, ""],
          ["Pause duration", mouse.pause_duration_mean_ms, "ms"],
          ["Click rate", mouse.click_rate_per_min, "/min"],
          ["Movement count", mouse.movement_count, ""],
        ])}
        ${renderMetricGroup("Routine shape", [
          ["Active minutes", usage.active_minutes, "min"],
          ["Sessions", usage.session_count, ""],
          ["Session mean", usage.session_length_mean_minutes, "min"],
        ])}
      </div>
    </section>
  `;
}

export function renderLiveStatsMarkup(stats: LiveStatsSnapshot): string {
  return `
    <div class="section-heading">
      <div>
      <p class="eyebrow">Live local stats</p>
        <h2 id="live-stats-title">Input timing</h2>
      </div>
      <p class="status">${getLiveStatsStatusText(stats)}</p>
    </div>
    ${stats.captureStatus === "failed" ? '<p class="warning-note">Native input tracking did not start. Rebuild or reinstall uiohook-napi, then restart the desktop app.</p>' : ""}
    <div class="live-stats-grid">
      ${renderLiveMetric("Keystrokes", stats.keystrokeCount.toString())}
      ${renderLiveMetric("Flight median", formatNullableMetricValue(stats.flightTimeMedianMs, "ms"))}
      ${renderLiveMetric("Mouse moves", stats.mouseMovementCount.toString())}
      ${renderLiveMetric("Mouse speed", formatNullableMetricValue(stats.mouseSpeedMean, "px/s"))}
      ${renderLiveMetric("Mouse pauses", stats.mousePauseCount.toString())}
      ${renderLiveMetric("Click rate", formatMetricValue(stats.clickRatePerMin, "/min"))}
    </div>
  `;
}

export function renderUserDashboardMarkup(
  vector: DailyFeatureVector | undefined,
  stats: LiveStatsSnapshot,
  displayName = "there",
): string {
  const summaries = createFeatureSummaries(vector, stats);
  const activityBars = createActivityBars(stats);

  return `
    <section class="user-dashboard" aria-labelledby="user-dashboard-title">
      <div class="hero-panel">
        <div>
          <p class="eyebrow">Private local dashboard</p>
          <h1 id="user-dashboard-title">Hi ${escapeHtml(displayName)}, your computer-use patterns are being summarized locally.</h1>
        </div>
        <div class="hero-status" data-hero-status>
          ${renderHeroStatus(vector, stats)}
        </div>
      </div>

      <div class="overview-grid">
        <section class="panel trend-panel" aria-labelledby="steadiness-chart-title">
          <div class="section-heading">
            <div>
              <p class="eyebrow">Behaviour chart</p>
              <h2 id="steadiness-chart-title">Today's steadiness signals</h2>
            </div>
            <p class="panel-note">${vector ? `Last stored ${escapeHtml(vector.date)}` : "Flush today to save a vector"}</p>
          </div>
          <div data-behaviour-chart>
            ${renderBehaviourChart(summaries)}
          </div>
        </section>

        <section class="panel" aria-labelledby="live-activity-title">
          <div class="section-heading compact">
            <div>
              <p class="eyebrow">Right now</p>
              <h2 id="live-activity-title">Live activity shape</h2>
            </div>
          </div>
          <div data-activity-bars>
            ${renderActivityBars(activityBars)}
          </div>
        </section>
      </div>

      <section class="daily-highlight-grid" aria-label="Today's saved daily details">
        ${renderDailyHighlight(
          "Flight median",
          formatMetricValue(vector?.feature_groups.keystroke?.flight_time_median_ms, "ms"),
          "Typing rhythm",
        )}
        ${renderDailyHighlight(
          "Click rate",
          formatMetricValue(vector?.feature_groups.mouse?.click_rate_per_min, "/min"),
          "Mouse steadiness",
        )}
      </section>

      <section class="feature-summary-grid" aria-label="Plain language feature summaries">
        ${summaries.map(renderFeatureSummaryCard).join("")}
      </section>
    </section>
  `;
}

function renderHeroStatus(
  vector: DailyFeatureVector | undefined,
  stats: LiveStatsSnapshot,
): string {
  return `
    <span>${getLiveStatsStatusText(stats)}</span>
    <strong>${vector ? "Today saved" : "Today not saved yet"}</strong>
  `;
}

function createActivityBars(stats: LiveStatsSnapshot): readonly (readonly [string, number])[] {
  return [
    ["Typing", Math.min(100, stats.keystrokeCount * 4)],
    ["Mouse", Math.min(100, stats.mouseMovementCount * 5)],
    ["Pace", scoreFromHigherIsBetter(stats.clickRatePerMin, 0.2, 6)],
  ] as const;
}

export function renderApp(root: HTMLElement): void {
  const state: DashboardState = {
    displayName: getProfileDisplayName(),
    currentView: "overview",
    liveStats: EMPTY_LIVE_STATS,
    operationStatus: "Waiting for API data",
  };

  const render = (): void => {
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

function renderShell(state: DashboardState): string {
  const activeView = state.currentView;

  return `
    <main class="app-shell">
      <header class="app-topbar" aria-labelledby="app-title">
        <div>
          <p class="eyebrow">Cognitive Fingerprint</p>
          <h1 id="app-title">${activeView === "overview" ? "My dashboard" : "Developer data"}</h1>
        </div>
        <div class="topbar-actions">
          <div class="view-switch" aria-label="View">
            <button class="view-button ${activeView === "overview" ? "view-button-active" : ""}" type="button" data-view="overview">Overview</button>
            <button class="view-button ${activeView === "developer" ? "view-button-active" : ""}" type="button" data-view="developer">Developer data</button>
          </div>
          <p class="status">${getRuntimeStatusText()}</p>
        </div>
      </header>

      ${
        activeView === "overview"
          ? renderUserDashboardMarkup(state.latestVector, state.liveStats, state.displayName)
          : renderDeveloperView(state)
      }

      <section class="toolbar" aria-label="Daily feature controls">
        <button class="primary-action" type="button" data-flush-now>${activeView === "developer" ? "Flush now" : "Save today's summary"}</button>
        <button class="secondary-action" type="button" data-refresh-latest>Refresh saved data</button>
        <p class="operation-status" data-operation-status>${escapeHtml(state.operationStatus)}</p>
      </section>
    </main>
  `;
}

function renderDeveloperView(state: DashboardState): string {
  return `
    <section class="developer-layout">
      <section class="live-stats" aria-labelledby="live-stats-title" data-live-stats-panel>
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
      if (view === "overview" || view === "developer") {
        state.currentView = view;
        state.operationStatus = view === "overview" ? "Showing overview" : "Showing developer data";
        render();
      }
    });
  }

  const bridge = getDailyFeatureBridge();
  const flushButton = root.querySelector<HTMLButtonElement>("[data-flush-now]");
  const refreshButton = root.querySelector<HTMLButtonElement>("[data-refresh-latest]");

  flushButton?.addEventListener("click", () => {
    void (async () => {
      state.operationStatus = "Saving today's summary";
      render();
      try {
        await bridge?.flushNow();
        await loadLatestVector(state, render);
      } catch {
        state.operationStatus = "Save unavailable";
        render();
      }
    })();
  });

  refreshButton?.addEventListener("click", () => {
    void loadLatestVector(state, render);
  });
}

function updateDynamicPanels(root: HTMLElement, state: DashboardState): void {
  const heroStatus = root.querySelector<HTMLElement>("[data-hero-status]");
  if (heroStatus) {
    heroStatus.innerHTML = renderHeroStatus(state.latestVector, state.liveStats);
  }

  const chartPanel = root.querySelector<HTMLElement>("[data-behaviour-chart]");
  if (chartPanel) {
    chartPanel.innerHTML = renderBehaviourChart(
      createFeatureSummaries(state.latestVector, state.liveStats),
    );
  }

  const activityPanel = root.querySelector<HTMLElement>("[data-activity-bars]");
  if (activityPanel) {
    activityPanel.innerHTML = renderActivityBars(createActivityBars(state.liveStats));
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

function getProfileDisplayName(): string {
  if (typeof window === "undefined") {
    return "there";
  }

  return window.cognitiveFingerprint?.profile?.displayName ?? "there";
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

function createFeatureSummaries(
  vector: DailyFeatureVector | undefined,
  stats: LiveStatsSnapshot,
): FeatureSummary[] {
  const keystroke = vector?.feature_groups.keystroke ?? {};
  const mouse = vector?.feature_groups.mouse ?? {};
  const usage = vector?.feature_groups.usage ?? {};

  return [
    createFeatureSummary(
      "Typing rhythm",
      scoreFromLowerIsBetter(
        keystroke.flight_time_iqr_ms ?? stats.flightTimeMedianMs ?? undefined,
        60,
        220,
      ),
      vector
        ? "Compared using today's saved typing timing summary."
        : "Live timing appears once you type for a while.",
    ),
    createFeatureSummary(
      "Mouse steadiness",
      scoreFromHigherIsBetter(mouse.path_efficiency, 0.35, 0.85),
      vector
        ? "Based on today's saved movement directness and pauses."
        : "Live movement appears once you move the mouse.",
    ),
    createFeatureSummary(
      "Routine shape",
      scoreFromHigherIsBetter(usage.active_minutes, 10, 90),
      vector
        ? "Based on active minutes and session count saved today."
        : "Save today's summary after a short session.",
    ),
  ];
}

function createFeatureSummary(label: string, score: number, description: string): FeatureSummary {
  return {
    label,
    score,
    description,
    tone: score >= 70 ? "steady" : score >= 52 ? "watching" : "waiting",
  };
}

function renderFeatureSummaryCard(summary: FeatureSummary): string {
  return `
    <article class="summary-card summary-card-${summary.tone}">
      <div>
        <h3>${escapeHtml(summary.label)}</h3>
        <p>${escapeHtml(summary.description)}</p>
      </div>
      <strong>${summary.score}</strong>
    </article>
  `;
}

function renderDailyHighlight(label: string, value: string, groupLabel: string): string {
  return `
    <article class="daily-highlight-card">
      <p>${escapeHtml(groupLabel)}</p>
      <div>
        <span>${escapeHtml(label)}</span>
        <strong>${escapeHtml(value)}</strong>
      </div>
    </article>
  `;
}

function renderBehaviourChart(summaries: FeatureSummary[]): string {
  const width = 640;
  const height = 220;
  const barWidth = 92;
  const gap = 78;
  const baselineY = 182;

  return `
    <figure class="behaviour-chart" aria-label="Behaviour summary chart">
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="behaviour-chart-title">
        <title id="behaviour-chart-title">Today behaviour chart</title>
        <line class="chart-guide" x1="24" y1="60" x2="${width - 24}" y2="60"></line>
        <line class="chart-guide" x1="24" y1="120" x2="${width - 24}" y2="120"></line>
        ${summaries
          .map((summary, index) => {
            const x = 70 + index * (barWidth + gap);
            const barHeight = Math.max(24, summary.score * 1.35);
            const y = baselineY - barHeight;
            return `
              <rect class="chart-bar chart-bar-${summary.tone}" x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" rx="8"></rect>
              <text class="chart-score" x="${x + barWidth / 2}" y="${y - 10}" text-anchor="middle">${summary.score}</text>
              <text class="chart-label" x="${x + barWidth / 2}" y="210" text-anchor="middle">${escapeHtml(summary.label)}</text>
            `;
          })
          .join("")}
      </svg>
    </figure>
  `;
}

function renderActivityBars(rows: readonly (readonly [label: string, value: number])[]): string {
  return `
    <div class="activity-bars">
      ${rows
        .map(
          ([label, value]) => `
            <div class="activity-row">
              <span>${escapeHtml(label)}</span>
              <div class="activity-track"><span style="width: ${Math.max(4, Math.min(100, value))}%"></span></div>
            </div>
          `,
        )
        .join("")}
    </div>
  `;
}

function scoreFromLowerIsBetter(
  value: number | undefined,
  goodValue: number,
  watchValue: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 50;
  }

  const ratio = (watchValue - value) / (watchValue - goodValue);
  return clampScore(50 + ratio * 45);
}

function scoreFromHigherIsBetter(
  value: number | undefined,
  watchValue: number,
  goodValue: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 50;
  }

  const ratio = (value - watchValue) / (goodValue - watchValue);
  return clampScore(50 + ratio * 45);
}

function clampScore(value: number): number {
  return Math.max(35, Math.min(95, Math.round(value)));
}

function renderMetricGroup(
  title: string,
  rows: Array<[label: string, value: number | undefined, unit: string]>,
): string {
  return `
    <article class="metric-card">
      <h3>${escapeHtml(title)}</h3>
      <dl>
        ${rows
          .map(
            ([label, value, unit]) => `
              <div class="metric-row">
                <dt>${escapeHtml(label)}</dt>
                <dd>${formatMetricValue(value, unit)}</dd>
              </div>
            `,
          )
          .join("")}
      </dl>
    </article>
  `;
}

function renderEmptyState(message: string): string {
  return `<section class="empty-state"><p>${escapeHtml(message)}</p></section>`;
}

function formatMetricValue(value: number | undefined, unit: string): string {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "n/a";
  }

  const formatted = Number.isInteger(value) ? value.toString() : value.toFixed(1);
  return unit ? `${formatted} ${escapeHtml(unit)}` : formatted;
}

function formatNullableMetricValue(value: number | null, unit: string): string {
  return value === null ? "n/a" : formatMetricValue(value, unit);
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

function renderLiveMetric(label: string, value: string): string {
  return `
    <article class="live-metric">
      <p>${escapeHtml(label)}</p>
      <strong>${escapeHtml(value)}</strong>
    </article>
  `;
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
