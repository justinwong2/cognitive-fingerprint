import type {
  DailyFeatureHistoryReadback,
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
type LanguageCode = "en" | "zh" | "ms" | "ta";
export type HistoryRange = "month" | "year" | "all";

interface DailyFeatureBridge {
  flushNow: () => Promise<unknown>;
  uploadTodayDailyFeature?: () => Promise<unknown>;
  fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
  fetchDailyFeatureHistory?: () => Promise<DailyFeatureHistoryReadback>;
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
  language: LanguageCode;
  latestVector?: DailyFeatureVector;
  historyVectors?: DailyFeatureVector[];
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

const NAV_ITEMS: readonly { view: ViewMode; labelKey: TranslationKey; groupKey: TranslationKey }[] =
  [
    { view: "dashboard", labelKey: "navDashboard", groupKey: "groupObserve" },
    { view: "history", labelKey: "navHistory", groupKey: "groupMeasure" },
    { view: "rules", labelKey: "navRules", groupKey: "groupInspect" },
    { view: "developer", labelKey: "navDeveloper", groupKey: "groupInspect" },
  ] as const;

const LANGUAGE_OPTIONS: readonly { code: LanguageCode; label: string }[] = [
  { code: "en", label: "English" },
  { code: "zh", label: "中文" },
  { code: "ms", label: "Bahasa Melayu" },
  { code: "ta", label: "தமிழ்" },
] as const;

const TRANSLATIONS = {
  en: {
    appName: "Cognitive Fingerprint",
    aggregateViewer: "Aggregate viewer",
    ariaSections: "Dashboard sections",
    navDashboard: "Dashboard",
    navHistory: "History",
    navRules: "Detection rules",
    navDeveloper: "Developer data",
    groupObserve: "Observe",
    groupMeasure: "Measure",
    groupInspect: "Inspect",
    languageLabel: "Language",
    switchToLight: "Switch to light mode",
    switchToDark: "Switch to dark mode",
    trackingLocally: "Tracking locally",
    currentSession: "Current session",
    liveAggregateStats: "Live aggregate stats",
    storedDailyVector: "Stored daily vector",
    refreshSavedData: "Refresh saved data",
    dailyFeatureControls: "Daily feature controls",
    showing: "Showing {view}",
    loadingSavedData: "Loading saved data",
    savedDataLoaded: "Saved data loaded",
    noSavedSummary: "No saved summary yet",
    savedHistoryLoaded: "Saved history loaded",
    noSavedHistoryYet: "No saved history yet",
    noStoredVectorLoaded: "No stored vector loaded",
    trackingUnavailable: "Tracking unavailable",
    startingTracker: "Starting tracker",
    waitingForActivity: "Waiting for activity",
    updatingLive: "Updating live",
    nativeInputWarning:
      "Native input tracking did not start. Rebuild or reinstall uiohook-napi, then restart the desktop app.",
  },
  zh: {
    appName: "Cognitive Fingerprint",
    aggregateViewer: "汇总数据查看器",
    ariaSections: "仪表板区域",
    navDashboard: "仪表板",
    navHistory: "历史记录",
    navRules: "检测规则",
    navDeveloper: "开发者数据",
    groupObserve: "观察",
    groupMeasure: "测量",
    groupInspect: "检查",
    languageLabel: "语言",
    switchToLight: "切换到浅色模式",
    switchToDark: "切换到深色模式",
    trackingLocally: "正在本机跟踪",
    currentSession: "当前会话",
    liveAggregateStats: "实时汇总统计",
    storedDailyVector: "已保存的每日向量",
    refreshSavedData: "刷新已保存数据",
    dailyFeatureControls: "每日特征控制",
    showing: "正在显示 {view}",
    loadingSavedData: "正在加载已保存数据",
    savedDataLoaded: "已保存数据已加载",
    noSavedSummary: "还没有已保存摘要",
    savedHistoryLoaded: "已保存历史已加载",
    noSavedHistoryYet: "还没有已保存历史",
    noStoredVectorLoaded: "未加载已保存向量",
    trackingUnavailable: "跟踪不可用",
    startingTracker: "正在启动跟踪器",
    waitingForActivity: "等待活动",
    updatingLive: "正在实时更新",
    nativeInputWarning: "原生输入跟踪未启动。请重建或重新安装 uiohook-napi，然后重启桌面应用。",
  },
  ms: {
    appName: "Cognitive Fingerprint",
    aggregateViewer: "Paparan agregat",
    ariaSections: "Bahagian papan pemuka",
    navDashboard: "Papan pemuka",
    navHistory: "Sejarah",
    navRules: "Peraturan pengesanan",
    navDeveloper: "Data pembangun",
    groupObserve: "Pantau",
    groupMeasure: "Ukur",
    groupInspect: "Semak",
    languageLabel: "Bahasa",
    switchToLight: "Tukar ke mod cerah",
    switchToDark: "Tukar ke mod gelap",
    trackingLocally: "Menjejak secara setempat",
    currentSession: "Sesi semasa",
    liveAggregateStats: "Statistik agregat langsung",
    storedDailyVector: "Vektor harian tersimpan",
    refreshSavedData: "Segar semula data tersimpan",
    dailyFeatureControls: "Kawalan ciri harian",
    showing: "Memaparkan {view}",
    loadingSavedData: "Memuatkan data tersimpan",
    savedDataLoaded: "Data tersimpan dimuatkan",
    noSavedSummary: "Belum ada ringkasan tersimpan",
    savedHistoryLoaded: "Sejarah tersimpan dimuatkan",
    noSavedHistoryYet: "Belum ada sejarah tersimpan",
    noStoredVectorLoaded: "Tiada vektor tersimpan dimuatkan",
    trackingUnavailable: "Penjejakan tidak tersedia",
    startingTracker: "Memulakan penjejak",
    waitingForActivity: "Menunggu aktiviti",
    updatingLive: "Mengemas kini langsung",
    nativeInputWarning:
      "Penjejakan input natif tidak bermula. Bina semula atau pasang semula uiohook-napi, kemudian mulakan semula aplikasi desktop.",
  },
  ta: {
    appName: "Cognitive Fingerprint",
    aggregateViewer: "தொகுப்பு தரவு பார்வை",
    ariaSections: "டாஷ்போர்டு பகுதிகள்",
    navDashboard: "டாஷ்போர்டு",
    navHistory: "வரலாறு",
    navRules: "கண்டறிதல் விதிகள்",
    navDeveloper: "டெவலப்பர் தரவு",
    groupObserve: "கவனிப்பு",
    groupMeasure: "அளவீடு",
    groupInspect: "ஆய்வு",
    languageLabel: "மொழி",
    switchToLight: "ஒளி முறைக்கு மாற்று",
    switchToDark: "இருள் முறைக்கு மாற்று",
    trackingLocally: "உள்ளூரில் கண்காணிக்கிறது",
    currentSession: "தற்போதைய அமர்வு",
    liveAggregateStats: "நேரடி தொகுப்பு புள்ளிவிவரங்கள்",
    storedDailyVector: "சேமித்த தினசரி வெக்டர்",
    refreshSavedData: "சேமித்த தரவை புதுப்பி",
    dailyFeatureControls: "தினசரி அம்ச கட்டுப்பாடுகள்",
    showing: "{view} காட்டப்படுகிறது",
    loadingSavedData: "சேமித்த தரவு ஏற்றப்படுகிறது",
    savedDataLoaded: "சேமித்த தரவு ஏற்றப்பட்டது",
    noSavedSummary: "சேமித்த சுருக்கம் இன்னும் இல்லை",
    savedHistoryLoaded: "சேமித்த வரலாறு ஏற்றப்பட்டது",
    noSavedHistoryYet: "சேமித்த வரலாறு இன்னும் இல்லை",
    noStoredVectorLoaded: "சேமித்த வெக்டர் ஏற்றப்படவில்லை",
    trackingUnavailable: "கண்காணிப்பு கிடைக்கவில்லை",
    startingTracker: "கண்காணிப்பி தொடங்குகிறது",
    waitingForActivity: "செயல்பாட்டுக்காக காத்திருக்கிறது",
    updatingLive: "நேரடியாக புதுப்பிக்கிறது",
    nativeInputWarning:
      "உள்ளூர் உள்ளீடு கண்காணிப்பு தொடங்கவில்லை. uiohook-napi-ஐ மீண்டும் கட்டமைக்கவும் அல்லது நிறுவவும், பின்னர் டெஸ்க்டாப் பயன்பாட்டை மீண்டும் தொடங்கவும்.",
  },
} as const;

type TranslationKey = keyof (typeof TRANSLATIONS)["en"];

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

type MetricDirection = "higher_worse" | "lower_worse";

interface EvaluationMetric {
  readonly group: string;
  readonly metric: string;
  readonly direction: MetricDirection;
}

interface DomainTrendPoint {
  readonly date: string;
  readonly score: number;
}

interface DomainSteadinessSummary {
  readonly key: string;
  readonly title: string;
  readonly drifting: boolean;
  readonly description: string;
  readonly points: DomainTrendPoint[];
}

const EVALUATION_PREVIEW_METRICS: readonly EvaluationMetric[] = DETECTION_RULES.metrics.map(
  ([group, metric, direction]) => ({
    group,
    metric,
    direction,
  }),
);

const DOMAIN_SUMMARY_COPY: Record<
  string,
  {
    readonly title: string;
    readonly steady: string;
    readonly watch: string;
  }
> = {
  keystroke: {
    title: "Typing rhythm",
    steady: "Your typing cadence is within its usual range.",
    watch: "Your typing cadence is varying more than usual.",
  },
  mouse: {
    title: "Mouse steadiness",
    steady: "Your mouse patterns look consistent with baseline.",
    watch: "Your mouse patterns show more variation lately.",
  },
  linguistic: {
    title: "Writing clarity",
    steady: "Writing clarity looks close to your baseline.",
    watch: "Writing clarity has moved outside the usual band.",
  },
  usage: {
    title: "Routine shape",
    steady: "Your daily routine is close to baseline.",
    watch: "Your daily routine shows some variation lately.",
  },
};

export function getRuntimeStatusText(language: LanguageCode = "en"): string {
  return t(language, "trackingLocally");
}

export function getNextTheme(theme: ThemeMode): ThemeMode {
  return theme === "light" ? "dark" : "light";
}

export function renderDailyFeatureMarkup(
  vector: DailyFeatureVector,
  language: LanguageCode = "en",
): string {
  return `
    <section class="panel latest-vector" aria-labelledby="latest-vector-title">
      <div class="section-heading">
        <div>
          <p class="eyebrow">${t(language, "storedDailyVector")}</p>
          <h2 id="latest-vector-title">${escapeHtml(vector.date)}</h2>
        </div>
      </div>
      ${renderVectorMetadata(vector)}
      ${renderQuality(vector)}
      ${renderFeatureGroups(vector)}
    </section>
  `;
}

export function renderLiveStatsMarkup(
  stats: LiveStatsSnapshot,
  language: LanguageCode = "en",
): string {
  return `
    <div class="section-heading">
      <div>
        <p class="eyebrow">${t(language, "currentSession")}</p>
        <h2 id="live-stats-title">${t(language, "liveAggregateStats")}</h2>
      </div>
      <p class="status">${getLiveStatsStatusText(stats, language)}</p>
    </div>
    ${
      stats.captureStatus === "failed"
        ? `<p class="warning-note">${t(language, "nativeInputWarning")}</p>`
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
  language: LanguageCode = "en",
  historyVectors?: readonly DailyFeatureVector[],
): string {
  return `
    <section class="user-view" aria-labelledby="dashboard-title">
      <p class="sr-only">User view for ${escapeHtml(displayName)}</p>
      <section class="panel live-stats user-live-stats" aria-labelledby="live-stats-title" data-live-stats-panel>
        ${renderLiveStatsMarkup(stats, language)}
      </section>

      ${renderSteadinessSectionMarkup(vector, dashboard, historyVectors)}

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
        ${vector ? renderDailyFeatureMarkup(vector, language) : renderEmptyState(t(language, "noStoredVectorLoaded"))}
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
  historyVectors: readonly DailyFeatureVector[] | undefined,
): string {
  if (!dashboard) {
    return renderPlaceholderSteadinessMarkup(vector, historyVectors);
  }

  if (dashboard.calibrating) {
    return renderCalibratingBannerMarkup(dashboard);
  }

  const status = dashboard.status;
  const disclosure = dashboard.caregiver_disclosure;
  const statusClass = getStatusTitleClass(dashboard);
  return `
      <section class="steady-panel" aria-labelledby="dashboard-title">
        <div class="steady-heading">
          <div>
            <p class="eyebrow">Overall steadiness</p>
            <h1 id="dashboard-title" class="status-title${statusClass}">${status ? escapeHtml(status.headline) : "No trend to show yet."}</h1>
            ${status ? `<p>${escapeHtml(status.detail)}</p>` : ""}
          </div>
          <div class="updated-block">
            <span>Last updated</span>
            <strong>${vector ? escapeHtml(formatReadableDate(vector.date)) : "Waiting for saved data"}</strong>
          </div>
        </div>
        ${renderSteadinessTrendMarkup(dashboard.overall_steadiness.slice(-60))}
        ${
          disclosure.shared && disclosure.display_name
            ? `<p class="disclosure-note">Shared with ${escapeHtml(disclosure.display_name)}, as you set up.</p>`
            : ""
        }
      </section>

      ${renderDomainCardGridMarkup(dashboard.groups, historyVectors)}
  `;
}

function getStatusTitleClass(dashboard: DashboardModel): string {
  const isWatchStatus =
    dashboard.tier === "tier_1" ||
    dashboard.tier === "tier_2" ||
    dashboard.groups.some((group) => group.drifting) ||
    dashboard.status?.headline.toLowerCase().includes("sustained change") === true;

  return isWatchStatus ? " status-title-watch" : " status-title-steady";
}

function renderDomainCardGridMarkup(
  groups: readonly DashboardGroup[],
  historyVectors: readonly DailyFeatureVector[] | undefined,
): string {
  const summaries = summarizeDomainCards(groups, historyVectors ?? []);

  return `
      <section class="steadiness-domain-grid" aria-label="Key pattern signals">
        ${summaries.map(renderDomainSteadinessCard).join("")}
      </section>
  `;
}

/** Static placeholder shown until the dashboard model loads; carries no real data. */
function renderPlaceholderSteadinessMarkup(
  vector: DailyFeatureVector | undefined,
  historyVectors: readonly DailyFeatureVector[] | undefined,
): string {
  const placeholderGroups: DashboardGroup[] = [
    { key: "keystroke", label: "Typing rhythm", drifting: false },
    { key: "mouse", label: "Mouse steadiness", drifting: false },
    { key: "linguistic", label: "Writing clarity", drifting: false },
    { key: "usage", label: "Routine shape", drifting: true },
  ];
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
        ${renderSteadinessChart(USER_STEADINESS_POINTS, "Composite steadiness over the last 60 days", ["Worth checking", "Usual range", "No concern"])}
      </section>

      ${renderDomainCardGridMarkup(placeholderGroups, historyVectors)}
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
    language: "en",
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
    language: getStoredLanguage(),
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
  void loadHistoryVectors(state, render);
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
      <aside class="app-sidebar" aria-label="${t(state.language, "ariaSections")}">
        <div class="sidebar-brand">
          <p class="eyebrow">${t(state.language, "appName")}</p>
          <strong>${t(state.language, "aggregateViewer")}</strong>
        </div>
        ${renderSidebarNav(state.currentView, state.language)}
      </aside>

      <section class="app-main app-main-${state.currentView}">
        <header class="app-topbar" aria-labelledby="app-title">
          <div>
            <p class="eyebrow">${getViewGroup(state.currentView, state.language)}</p>
            <h1 id="app-title">${getViewTitle(state.currentView, state.language)}</h1>
          </div>
          <div class="topbar-actions">
            <label class="language-select-label">
              <span>${t(state.language, "languageLabel")}</span>
              <select data-language-select>
                ${LANGUAGE_OPTIONS.map(
                  (option) => `
                    <option value="${option.code}" ${option.code === state.language ? "selected" : ""}>
                      ${escapeHtml(option.label)}
                    </option>
                  `,
                ).join("")}
              </select>
            </label>
            <button class="theme-toggle" type="button" aria-pressed="${state.theme === "dark"}" data-theme-toggle>
              <span aria-hidden="true">${state.theme === "dark" ? "&#9728;" : "&#9790;"}</span>
              <span class="sr-only">${
                state.theme === "dark"
                  ? t(state.language, "switchToLight")
                  : t(state.language, "switchToDark")
              }</span>
            </button>
            <p class="status">${getRuntimeStatusText(state.language)}</p>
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
    <section class="toolbar" aria-label="${t(state.language, "dailyFeatureControls")}">
      ${
        state.currentView === "developer"
          ? '<button class="primary-action" type="button" data-flush-now>Flush now</button>'
          : ""
      }
      <button class="secondary-action" type="button" data-refresh-latest>${t(state.language, "refreshSavedData")}</button>
      <p class="operation-status" data-operation-status>${escapeHtml(state.operationStatus)}</p>
    </section>
  `;
}

function renderSidebarNav(activeView: ViewMode, language: LanguageCode): string {
  let lastGroup: TranslationKey | "" = "";
  const visibleItems =
    activeView === "dashboard"
      ? NAV_ITEMS.filter((item) => item.groupKey !== "groupInspect")
      : NAV_ITEMS;

  return `
    <nav class="sidebar-nav">
      ${visibleItems
        .map((item) => {
          const groupLabel =
            item.groupKey === lastGroup
              ? ""
              : `<p class="sidebar-group">${t(language, item.groupKey)}</p>`;
          lastGroup = item.groupKey;
          return `
          ${groupLabel}
          <button class="sidebar-item ${activeView === item.view ? "sidebar-item-active" : ""}" type="button" data-view="${item.view}">
            ${t(language, item.labelKey)}
          </button>
        `;
        })
        .join("")}
    </nav>
  `;
}

function renderActiveView(state: DashboardState): string {
  if (state.currentView === "history") {
    return renderHistoryView(state.dashboard, state.historyRange, state.historyVectors);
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
    state.language,
    state.historyVectors,
  );
}

function renderDeveloperView(state: DashboardState): string {
  return `
    <section class="developer-layout">
      <section class="panel live-stats" aria-labelledby="live-stats-title" data-live-stats-panel>
        ${renderLiveStatsMarkup(state.liveStats, state.language)}
      </section>
      <div class="dashboard-content" data-dashboard-content>
        ${
          state.latestVector
            ? renderDailyFeatureMarkup(state.latestVector, state.language)
            : renderEmptyState(t(state.language, "noStoredVectorLoaded"))
        }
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
        state.operationStatus = t(state.language, "showing", {
          view: getViewTitle(view, state.language).toLowerCase(),
        });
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
  const languageSelect = root.querySelector<HTMLSelectElement>("[data-language-select]");

  languageSelect?.addEventListener("change", () => {
    if (!isLanguageCode(languageSelect.value)) {
      return;
    }
    state.language = languageSelect.value;
    storeLanguage(state.language);
    render();
  });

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
      void loadHistoryVectors(state, render);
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
    liveStatsPanel.innerHTML = renderLiveStatsMarkup(state.liveStats, state.language);
  }
}

async function loadLatestVector(state: DashboardState, render: () => void): Promise<void> {
  const bridge = getDailyFeatureBridge();
  if (!bridge) {
    return;
  }

  state.operationStatus = t(state.language, "loadingSavedData");
  render();

  try {
    const readback = await bridge.fetchLatestDailyFeature();
    state.latestVector = readback.daily_feature;
    state.operationStatus = t(state.language, "savedDataLoaded");
  } catch {
    state.latestVector = undefined;
    state.operationStatus = t(state.language, "noSavedSummary");
  }

  render();
}

async function loadHistoryVectors(state: DashboardState, render: () => void): Promise<void> {
  const bridge = getDailyFeatureBridge();
  if (!bridge?.fetchDailyFeatureHistory) {
    return;
  }

  try {
    const readback = await bridge.fetchDailyFeatureHistory();
    state.historyVectors = readback.daily_features;
    state.operationStatus = t(state.language, "savedHistoryLoaded");
  } catch {
    state.historyVectors = undefined;
    state.operationStatus = t(state.language, "noSavedHistoryYet");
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
  historyVectors: readonly DailyFeatureVector[] | undefined = undefined,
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
      <p class="panel-note">Distance from your usual pattern, day by day. Higher means worth checking; gaps are days without enough activity.</p>
      ${renderSteadinessTrendMarkup(points)}
    </section>
    ${renderRawHistoryGraphPanel(historyVectors)}
  `;
}

function renderRawHistoryGraphPanel(vectors: readonly DailyFeatureVector[] | undefined): string {
  if (!vectors || vectors.length === 0) {
    return "";
  }

  return `
    <section class="panel history-raw-panel" aria-labelledby="history-raw-title">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Saved feature vectors</p>
          <h2 id="history-raw-title">Feature history</h2>
        </div>
        <p class="panel-note">${vectors.length} stored daily vectors</p>
      </div>
      <div class="history-graph-grid" aria-label="Raw history graphs">
        ${HISTORY_GRAPH_FIELDS.map((fieldName) => renderRawHistoryGraph(fieldName, vectors)).join("")}
      </div>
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
  const height = 260;
  const paddingLeft = 52;
  const paddingRight = 16;
  const paddingTop = 18;
  const paddingBottom = 50;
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
      <text class="steadiness-axis-label" x="6" y="${paddingTop + 4}">Worth checking</text>
      <text class="steadiness-axis-label" x="6" y="${usualY + 4}">Usual range</text>
      <text class="steadiness-axis-label" x="6" y="${height - paddingBottom + 4}">No concern</text>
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
  const y = height - paddingBottom + 32;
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

function summarizeDomainCards(
  groups: readonly DashboardGroup[],
  historyVectors: readonly DailyFeatureVector[],
): DomainSteadinessSummary[] {
  const metrics = EVALUATION_PREVIEW_METRICS.map((metric) => ({
    ...metric,
    stats: baselineStats(historyVectors, metric),
  }));

  return groups.map((group) => {
    const copy = DOMAIN_SUMMARY_COPY[group.key] ?? {
      title: group.label,
      steady: `${group.label} looks close to baseline.`,
      watch: `${group.label} is moving outside the usual band.`,
    };
    const groupMetrics = metrics.filter(
      (metric) => metric.group === group.key && metric.stats !== undefined,
    );
    const points =
      groupMetrics.length > 0
        ? historyVectors.map((vector) => ({
            date: vector.date,
            score: groupScore(vector, groupMetrics),
          }))
        : [];

    return {
      key: group.key,
      title: group.label || copy.title,
      drifting: group.drifting,
      description: group.drifting ? copy.watch : copy.steady,
      points,
    };
  });
}

function baselineStats(
  vectors: readonly DailyFeatureVector[],
  metric: EvaluationMetric,
): { mean: number; sd: number } | undefined {
  const values = vectors
    .map((vector) => getFeatureNumber(vector, metric.group, metric.metric))
    .filter((value): value is number => value !== null);
  if (values.length < 3) {
    return undefined;
  }

  const baselineValues = values.slice(0, Math.max(3, Math.floor(values.length / 2)));
  const mean = baselineValues.reduce((sum, value) => sum + value, 0) / baselineValues.length;
  const variance =
    baselineValues.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
    Math.max(1, baselineValues.length - 1);
  return {
    mean,
    sd: Math.max(Math.sqrt(variance), DETECTION_RULES.baseline.sdFloor),
  };
}

function groupScore(
  vector: DailyFeatureVector,
  metrics: ReadonlyArray<EvaluationMetric & { stats?: { mean: number; sd: number } }>,
): number {
  const zValues = metrics
    .map((metric) => {
      if (!metric.stats) {
        return null;
      }
      const value = getFeatureNumber(vector, metric.group, metric.metric);
      if (value === null) {
        return null;
      }
      const rawZ = (value - metric.stats.mean) / metric.stats.sd;
      const correctedZ = metric.direction === "lower_worse" ? -rawZ : rawZ;
      return Math.max(-4, Math.min(4, correctedZ));
    })
    .filter((value): value is number => value !== null);

  if (zValues.length === 0) {
    return 0;
  }

  const mean = zValues.reduce((sum, value) => sum + value, 0) / zValues.length;
  return Math.max(0, Number(mean.toFixed(3)));
}

function renderDomainSteadinessCard(domain: DomainSteadinessSummary): string {
  const statusLabel = domain.drifting ? "Worth checking" : "No concern";
  return `
    <article class="steadiness-domain-card steadiness-domain-card-${domain.drifting ? "watch" : "steady"}">
      <div>
        <p>${escapeHtml(domain.title)}</p>
        <strong class="domain-status domain-status-${domain.drifting ? "watch" : "steady"}">${statusLabel}</strong>
      </div>
      <span>${escapeHtml(domain.description)}</span>
      ${
        domain.points.length > 1
          ? renderDomainSparkline(domain.points, `${domain.title} trend`)
          : renderToneSparkline(domain.drifting ? "watch" : "good")
      }
    </article>
  `;
}

// Inset sparkline points from the viewBox edges: the side/top pads keep the
// 3px stroke and its round caps from being clipped, and the larger bottom pad
// leaves visible space under the lowest point so the line never sits flush
// against the bottom of the card.
const SPARKLINE_PAD_X = 3;
const SPARKLINE_PAD_TOP = 4;
const SPARKLINE_PAD_BOTTOM = 10;

function renderDomainSparkline(points: readonly DomainTrendPoint[], label: string): string {
  const width = 180;
  const height = 54;
  const maxScore = Math.max(2, ...points.map((point) => point.score));
  const xForIndex = (index: number): number =>
    round2(
      SPARKLINE_PAD_X + ((width - 2 * SPARKLINE_PAD_X) * index) / Math.max(1, points.length - 1),
    );
  const yForScore = (score: number): number =>
    round2(
      SPARKLINE_PAD_TOP +
        (height - SPARKLINE_PAD_TOP - SPARKLINE_PAD_BOTTOM) *
          (1 - Math.min(score, maxScore) / maxScore),
    );
  const linePoints = points
    .map((point, index) => `${xForIndex(index)},${yForScore(point.score)}`)
    .join(" ");

  return `
    <svg class="steadiness-sparkline" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(label)}">
      <polyline points="${linePoints}"></polyline>
    </svg>
  `;
}

function renderToneSparkline(tone: "good" | "watch"): string {
  const width = 98;
  const height = 24;
  const padTop = 3;
  const padBottom = 6;
  const values =
    tone === "good" ? [44, 45, 43, 44, 42, 45, 43, 44] : [42, 43, 41, 42, 39, 40, 44, 46];
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const valueRange = maxValue - minValue || 1;
  const points = values
    .map((value, index) => {
      const x =
        SPARKLINE_PAD_X + ((width - 2 * SPARKLINE_PAD_X) * index) / Math.max(1, values.length - 1);
      const y = padTop + (height - padTop - padBottom) * (1 - (value - minValue) / valueRange);
      return `${round2(x)},${round2(y)}`;
    })
    .join(" ");

  return `
    <svg class="steadiness-sparkline" viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <polyline points="${points}"></polyline>
    </svg>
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

function getFeatureNumber(
  vector: DailyFeatureVector,
  groupName: string,
  metricName: string,
): number | null {
  if (groupName === "usage" && metricName === "session_count") {
    return vector.feature_groups.usage?.session_count ?? vector.quality.session_count ?? null;
  }

  const value = vector.feature_groups[groupName]?.[metricName];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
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

function getStoredLanguage(): LanguageCode {
  if (typeof window === "undefined") {
    return "en";
  }

  const storedLanguage = window.localStorage.getItem("cognitive-fingerprint-language");
  return isLanguageCode(storedLanguage) ? storedLanguage : "en";
}

function storeLanguage(language: LanguageCode): void {
  if (typeof window !== "undefined") {
    window.localStorage.setItem("cognitive-fingerprint-language", language);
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

function isLanguageCode(value: string | null): value is LanguageCode {
  return value === "en" || value === "zh" || value === "ms" || value === "ta";
}

function getViewTitle(view: ViewMode, language: LanguageCode): string {
  if (view === "history") {
    return t(language, "navHistory");
  }
  if (view === "rules") {
    return t(language, "navRules");
  }
  if (view === "developer") {
    return t(language, "navDeveloper");
  }
  return t(language, "navDashboard");
}

function getViewGroup(view: ViewMode, language: LanguageCode): string {
  const groupKey = NAV_ITEMS.find((item) => item.view === view)?.groupKey ?? "groupObserve";
  return t(language, groupKey);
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

function getLiveStatsStatusText(stats: LiveStatsSnapshot, language: LanguageCode = "en"): string {
  if (stats.captureStatus === "failed") {
    return t(language, "trackingUnavailable");
  }

  if (stats.captureStatus === "starting") {
    return t(language, "startingTracker");
  }

  return stats.updatedAt === null ? t(language, "waitingForActivity") : t(language, "updatingLive");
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

function t(
  language: LanguageCode,
  key: TranslationKey,
  replacements: Partial<Record<"view", string>> = {},
): string {
  let text: string = TRANSLATIONS[language][key] ?? TRANSLATIONS.en[key];
  for (const [placeholder, value] of Object.entries(replacements)) {
    text = text.replaceAll(`{${placeholder}}`, value);
  }
  return escapeHtml(text);
}
