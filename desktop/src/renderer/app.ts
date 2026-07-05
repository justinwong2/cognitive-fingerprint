import type { DailyFeatureReadback, DailyFeatureVector } from "../sync/dailyFeatureClient";

export const desktopRendererToolingStatus = "ready" as const;

interface DailyFeatureBridge {
  sendCannedDailyFeature: () => Promise<unknown>;
  fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
}

declare global {
  interface Window {
    cognitiveFingerprint?: {
      status: "ready";
      dailyFeatures: DailyFeatureBridge;
    };
  }
}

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

export function renderApp(root: HTMLElement): void {
  root.innerHTML = `
    <main class="app-shell">
      <section class="dashboard-header" aria-labelledby="app-title">
        <div>
          <p class="eyebrow">Local desktop pipeline</p>
          <h1 id="app-title">Cognitive Fingerprint</h1>
        </div>
        <p class="status">${getRuntimeStatusText()}</p>
      </section>
      <section class="toolbar" aria-label="Daily feature controls">
        <button class="primary-action" type="button" data-send-canned-vector>
          Send canned vector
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
  const sendButton = root.querySelector<HTMLButtonElement>("[data-send-canned-vector]");
  const refreshButton = root.querySelector<HTMLButtonElement>("[data-refresh-latest]");

  if (!bridge || !content || !operationStatus || !sendButton || !refreshButton) {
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

  sendButton.addEventListener("click", () => {
    void (async () => {
      operationStatus.textContent = "Sending canned vector";
      try {
        await bridge.sendCannedDailyFeature();
        await loadLatest();
      } catch {
        operationStatus.textContent = "Upload unavailable";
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

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
