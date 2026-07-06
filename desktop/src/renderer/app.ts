import type { DailyFeatureReadback, DailyFeatureVector } from "../sync/dailyFeatureClient";
import { type ConsentBridge, mountConsentGate } from "./consent";
import logoUrl from "./assets/logo.png";

export const desktopRendererToolingStatus = "ready" as const;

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
}

interface LiveStatsBridge {
  fetchCurrentLiveStats: () => Promise<LiveStatsSnapshot>;
  onLiveStatsUpdate: (listener: (stats: LiveStatsSnapshot) => void) => () => void;
}

declare global {
  interface Window {
    cognitiveFingerprint?: {
      status: "ready";
      consent: ConsentBridge;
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
};

export function getRuntimeStatusText(): string {
  return "Runtime ready";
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
          ["Routine variability", usage.routine_variability, ""],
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
      <p class="status">${stats.updatedAt === null ? "Waiting for activity" : "Updating live"}</p>
    </div>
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

export function renderDashboard(root: HTMLElement): void {
  root.innerHTML = `
    <main class="app-shell">
      <section class="dashboard-header" aria-labelledby="app-title">
        <div class="brand-lockup">
          <img class="brand-mark brand-mark-compact" src="${logoUrl}" alt="" />
          <div>
            <p class="eyebrow">Local desktop pipeline</p>
            <h1 id="app-title">Cognitive Fingerprint</h1>
          </div>
        </div>
        <p class="status">${getRuntimeStatusText()}</p>
      </section>
      <section class="live-stats" aria-labelledby="live-stats-title" data-live-stats-panel>
        ${renderLiveStatsMarkup(EMPTY_LIVE_STATS)}
      </section>
      <section class="toolbar" aria-label="Daily feature controls">
        <button class="primary-action" type="button" data-flush-now>
          Flush now
        </button>
        <button class="secondary-action" type="button" data-refresh-latest>
          Refresh
        </button>
        <p class="operation-status" data-operation-status>Waiting for API data</p>
      </section>
      <div class="dashboard-content" data-dashboard-content>
        ${renderEmptyState("No stored vector loaded")}
      </div>
    </main>
  `;

  const bridge = getDailyFeatureBridge();
  const content = root.querySelector<HTMLElement>("[data-dashboard-content]");
  const operationStatus = root.querySelector<HTMLElement>("[data-operation-status]");
  const flushButton = root.querySelector<HTMLButtonElement>("[data-flush-now]");
  const refreshButton = root.querySelector<HTMLButtonElement>("[data-refresh-latest]");
  const liveStatsPanel = root.querySelector<HTMLElement>("[data-live-stats-panel]");

  bindLiveStatsPanel(liveStatsPanel);

  if (!bridge || !content || !operationStatus || !flushButton || !refreshButton) {
    return;
  }

  const loadLatest = async (): Promise<void> => {
    operationStatus.textContent = "Loading latest vector";
    try {
      const readback = await bridge.fetchLatestDailyFeature();
      content.innerHTML = renderDailyFeatureMarkup(readback.daily_feature);
      operationStatus.textContent = "Latest vector loaded";
    } catch {
      content.innerHTML = renderEmptyState("No stored vector returned");
      operationStatus.textContent = "Readback unavailable";
    }
  };

  flushButton.addEventListener("click", () => {
    void (async () => {
      operationStatus.textContent = "Flushing today's vector";
      try {
        await bridge.flushNow();
        await loadLatest();
      } catch {
        operationStatus.textContent = "Flush unavailable";
      }
    })();
  });
  refreshButton.addEventListener("click", () => {
    void loadLatest();
  });

  void loadLatest();
}

function getDailyFeatureBridge(): DailyFeatureBridge | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.cognitiveFingerprint?.dailyFeatures;
}

function getConsentBridge(): ConsentBridge | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.cognitiveFingerprint?.consent;
}

function bindLiveStatsPanel(panel: HTMLElement | null): void {
  const bridge = getLiveStatsBridge();
  if (!bridge || !panel) {
    return;
  }

  void bridge
    .fetchCurrentLiveStats()
    .then((stats) => {
      panel.innerHTML = renderLiveStatsMarkup(stats);
    })
    .catch(() => {
      panel.innerHTML = renderLiveStatsMarkup(EMPTY_LIVE_STATS);
    });

  bridge.onLiveStatsUpdate((stats) => {
    panel.innerHTML = renderLiveStatsMarkup(stats);
  });
}

function getLiveStatsBridge(): LiveStatsBridge | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.cognitiveFingerprint?.liveStats;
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
