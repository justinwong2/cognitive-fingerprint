import type {
  DailyFeatureHistoryReadback,
  DailyFeatureReadback,
  DailyFeatureVector,
  DashboardGroup,
  DashboardModel,
  InviteCaregiverRequest,
  InviteCaregiverResponse,
  MonthlyTrendProxy,
  SteadinessPoint,
} from "../sync/dailyFeatureClient";
import type { ConsentSetupProfile } from "../sync/consentStore";
import { type ConsentBridge, mountConsentGate } from "./consent";
import logoUrl from "./assets/logo.png";

export const desktopRendererToolingStatus = "ready" as const;

type ViewMode = "dashboard" | "history" | "rules" | "developer";
type ThemeMode = "light" | "dark";
type LanguageCode = "en" | "zh" | "ms" | "ta";
type DashboardChartRange = "day" | "week" | "month";
type LiveWidgetPosition = { left: number; top: number };
export type HistoryRange = "month" | "year" | "all";

interface DailyFeatureBridge {
  flushNow: () => Promise<unknown>;
  uploadTodayDailyFeature?: () => Promise<unknown>;
  fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
  fetchDailyFeatureHistory?: () => Promise<DailyFeatureHistoryReadback>;
  fetchDashboard?: () => Promise<DashboardModel>;
  inviteCaregiver?: (payload: InviteCaregiverRequest) => Promise<InviteCaregiverResponse>;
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

interface UiBridge {
  confirm: (message: string) => Promise<boolean>;
}

interface DashboardState {
  displayName: string;
  setupProfile?: ConsentSetupProfile;
  currentView: ViewMode;
  theme: ThemeMode;
  language: LanguageCode;
  latestVector?: DailyFeatureVector;
  historyVectors?: DailyFeatureVector[];
  dashboard?: DashboardModel;
  historyRange: HistoryRange;
  dashboardRange: DashboardChartRange;
  dashboardWeekRangeWeeks: number;
  dashboardMonthRangeMonths: number;
  liveStats: LiveStatsSnapshot;
  liveWidgetMinimized: boolean;
  liveWidgetPosition?: LiveWidgetPosition;
  operationStatus: string;
  // A caregiver invited from the Settings form this session, so the caregiver board
  // reflects it immediately (the consent-setup caregiver lives in `setupProfile`).
  settingsCaregiver?: { name: string; email: string };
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
      ui?: UiBridge;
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

const DEFAULT_DASHBOARD_WEEK_RANGE_WEEKS = 12;
const MIN_DASHBOARD_WEEK_RANGE_WEEKS = 1;
const MAX_DASHBOARD_WEEK_RANGE_WEEKS = 12;
const DEFAULT_DASHBOARD_MONTH_RANGE_MONTHS = 3;
const MIN_DASHBOARD_MONTH_RANGE_MONTHS = 1;
const MAX_DASHBOARD_MONTH_RANGE_MONTHS = 6;

const FEATURE_GROUP_LABELS: Record<string, string> = {
  keystroke: "Typing rhythm",
  linguistic: "Writing clarity",
  mouse: "Mouse steadiness",
  usage: "Daily routine",
};

const FEATURE_FIELD_LABELS: Record<string, string> = {
  active_minutes: "Active time",
  backspace_rate_per_100_keys: "Backspace rhythm",
  click_rate_per_min: "Click pace",
  flight_time_iqr_ms: "Typing rhythm range",
  flight_time_median_ms: "Time between keys",
  hold_time_iqr_ms: "Key hold range",
  hold_time_median_ms: "Key hold time",
  idea_density_per_10_words: "Idea density",
  mattr: "Word variety",
  mean_sentence_length_words: "Sentence length",
  movement_count: "Mouse movement",
  movement_speed_mean: "Mouse speed",
  movement_speed_variability: "Mouse speed range",
  path_efficiency: "Pointer directness",
  pause_count: "Mouse pauses",
  pause_duration_mean_ms: "Pause length",
  pause_rate_per_100_keys: "Typing pauses",
  pronoun_noun_ratio: "Pronoun balance",
  routine_variability: "Routine variability",
  self_correction_rate: "Self-corrections",
  self_correction_rate_per_100_words: "Self-corrections",
  session_count: "Work sessions",
  session_length_mean_minutes: "Typical session length",
  typing_speed_keys_per_min: "Typing pace",
};

const FEATURE_FIELD_UNITS: Record<string, string> = {
  active_minutes: "min",
  click_rate_per_min: "/min",
  flight_time_iqr_ms: "ms",
  flight_time_median_ms: "ms",
  hold_time_iqr_ms: "ms",
  hold_time_median_ms: "ms",
  idea_density_per_10_words: "/10 words",
  mean_sentence_length_words: "words",
  movement_speed_mean: "px/ms",
  movement_speed_variability: "px/ms",
  pause_duration_mean_ms: "ms",
  session_length_mean_minutes: "min",
  typing_speed_keys_per_min: "keys/min",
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
    aggregateViewer: "Cognitive Fingerprint",
    ariaSections: "Dashboard sections",
    navDashboard: "Overview",
    navHistory: "Live activity",
    navRules: "How it's measured",
    navDeveloper: "Settings",
    groupObserve: "Today",
    groupMeasure: "Live",
    groupInspect: "Sharing",
    languageLabel: "Language",
    switchToLight: "Switch to light mode",
    switchToDark: "Switch to dark mode",
    trackingLocally: "Tracking locally",
    currentSession: "Current session",
    liveAggregateStats: "Today's activity",
    storedDailyVector: "Saved summary",
    refreshSavedData: "Refresh saved data",
    dailyFeatureControls: "Daily feature controls",
    showing: "Showing {view}",
    loadingSavedData: "Loading today's summary",
    savedDataLoaded: "Today's summary is saved",
    noSavedSummary: "No summary saved yet",
    savedHistoryLoaded: "Saved history loaded",
    noSavedHistoryYet: "No saved history yet",
    noStoredVectorLoaded: "No summary saved yet",
    trackingUnavailable: "Tracking unavailable",
    startingTracker: "Starting tracker",
    waitingForActivity: "Waiting for activity",
    updatingLive: "Updating live",
    nativeInputWarning:
      "We couldn't start tracking on this computer. Please restart the app. If it keeps happening, ask for help.",
  },
  zh: {
    appName: "Cognitive Fingerprint",
    aggregateViewer: "汇总数据查看器",
    ariaSections: "仪表板区域",
    navDashboard: "仪表板",
    navHistory: "历史记录",
    navRules: "如何测量",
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
    navRules: "Cara ia diukur",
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
    navRules: "எப்படி அளக்கப்படுகிறது",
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

const DAILY_GROUP_METRICS: readonly {
  readonly group: "keystroke" | "mouse" | "usage" | "linguistic";
  readonly label: string;
  readonly metric: string;
  readonly metricLabel: string;
  readonly unit: string;
  readonly direction: MetricDirection;
  readonly reference: number;
}[] = [
  {
    group: "keystroke",
    label: "Keystroke",
    metric: "flight_time_median_ms",
    metricLabel: "flight time",
    unit: "ms",
    direction: "higher_worse",
    reference: 120,
  },
  {
    group: "mouse",
    label: "Mouse",
    metric: "movement_speed_mean",
    metricLabel: "movement speed",
    unit: "px/ms",
    direction: "lower_worse",
    reference: 420,
  },
  {
    group: "usage",
    label: "Usage",
    metric: "active_minutes",
    metricLabel: "active minutes",
    unit: "min",
    direction: "lower_worse",
    reference: 96,
  },
  {
    group: "linguistic",
    label: "Linguistic",
    metric: "idea_density_per_10_words",
    metricLabel: "idea density",
    unit: "/10 words",
    direction: "lower_worse",
    reference: 5.8,
  },
] as const;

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
      ${renderFeatureGroups(vector)}
    </section>
  `;
}

export function renderLiveStatsMarkup(
  stats: LiveStatsSnapshot,
  language: LanguageCode = "en",
): string {
  return `
    <div class="live-session-header">
      <div>
        <p class="eyebrow">${t(language, "currentSession")}</p>
        <h2 id="live-stats-title">This session</h2>
      </div>
      <time>${formatSessionClock(stats.updatedAt)}</time>
    </div>
    ${
      stats.captureStatus === "failed"
        ? `<p class="warning-note">${t(language, "nativeInputWarning")}</p>`
        : ""
    }
    <div class="live-stats-grid">
      ${renderLiveMetric("Keystrokes", stats.keystrokeCount.toLocaleString("en-US"))}
      ${renderLiveMetric("Typing rhythm", formatNullableMetricValue(stats.flightTimeMedianMs, "ms"))}
      ${renderLiveMetric("Mouse steadiness", formatNullableMetricValue(stats.mouseSpeedMean, "px/ms"))}
    </div>
    <p class="live-session-status">${getLiveStatsStatusText(stats, language)}</p>
    <p class="live-privacy-note">The words you type are never stored.</p>
  `;
}

function renderLiveWidgetPositionStyle(position: LiveWidgetPosition | undefined): string {
  if (!position) {
    return "";
  }

  return `style="left: ${position.left}px; top: ${position.top}px; right: auto; bottom: auto;"`;
}

function applyLiveWidgetPosition(widget: HTMLElement, position: LiveWidgetPosition): void {
  widget.style.left = `${position.left}px`;
  widget.style.top = `${position.top}px`;
  widget.style.right = "auto";
  widget.style.bottom = "auto";
}

function renderOverviewControlsMarkup(theme: ThemeMode, language: LanguageCode): string {
  // The main topbar (with the language + theme controls) is hidden on the dashboard
  // view, so surface the same controls inside the overview itself.
  return `
    <div class="overview-controls topbar-actions">
      <label class="language-select-label">
        <span>${t(language, "languageLabel")}</span>
        <select data-language-select>
          ${LANGUAGE_OPTIONS.map(
            (option) => `
              <option value="${option.code}" ${option.code === language ? "selected" : ""}>
                ${escapeHtml(option.label)}
              </option>
            `,
          ).join("")}
        </select>
      </label>
      <button class="theme-toggle" type="button" aria-pressed="${theme === "dark"}" data-theme-toggle>
        <span aria-hidden="true">${theme === "dark" ? "&#9728;" : "&#9790;"}</span>
        <span class="sr-only">${
          theme === "dark" ? t(language, "switchToLight") : t(language, "switchToDark")
        }</span>
      </button>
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
  dashboardRange: DashboardChartRange = "day",
  liveWidgetPosition?: LiveWidgetPosition,
  dashboardWeekRangeWeeks = DEFAULT_DASHBOARD_WEEK_RANGE_WEEKS,
  dashboardMonthRangeMonths = DEFAULT_DASHBOARD_MONTH_RANGE_MONTHS,
  setupProfile?: ConsentSetupProfile,
  invitedCaregiverName?: string,
  theme: ThemeMode = "light",
  liveWidgetMinimized = false,
): string {
  return `
    <section class="user-view" aria-labelledby="dashboard-title">
      <p class="sr-only">User view for ${escapeHtml(displayName)}</p>
      ${renderOverviewControlsMarkup(theme, language)}

      ${renderSteadinessSectionMarkup(
        vector,
        dashboard,
        historyVectors,
        dashboardRange,
        dashboardWeekRangeWeeks,
        dashboardMonthRangeMonths,
      )}

      <div class="dashboard-lower-grid">
        ${renderWatchStatusCard(dashboard, setupProfile, invitedCaregiverName)}
        ${renderSharingCard(dashboard, setupProfile, invitedCaregiverName)}
      </div>

      ${dashboard ? "" : renderPlaceholderCalibrationMarkup()}
      <section
        class="live-stats user-live-stats${liveWidgetMinimized ? " live-stats-minimized" : ""}"
        aria-labelledby="live-stats-title"
        aria-expanded="${liveWidgetMinimized ? "false" : "true"}"
        data-live-stats-panel
        data-live-widget
        ${renderLiveWidgetPositionStyle(liveWidgetPosition)}
      >
        <button
          class="live-minimize-button"
          type="button"
          aria-label="${liveWidgetMinimized ? "Restore live session monitor" : "Minimize live session monitor"}"
          data-live-stats-minimize
        >
          <span aria-hidden="true">${liveWidgetMinimized ? "+" : "_"}</span>
        </button>
        <button class="live-drag-handle" type="button" aria-label="Move live session monitor" data-live-stats-drag-handle>
          <span aria-hidden="true">::</span>
        </button>
        <div data-live-stats-content>
          ${renderLiveStatsMarkup(stats, language)}
        </div>
      </section>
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
  dashboardRange: DashboardChartRange,
  dashboardWeekRangeWeeks: number,
  dashboardMonthRangeMonths: number,
): string {
  if (!dashboard) {
    return renderPlaceholderSteadinessMarkup(
      vector,
      historyVectors,
      dashboardRange,
      dashboardWeekRangeWeeks,
      dashboardMonthRangeMonths,
    );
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
            <p class="eyebrow">Overall steadiness · last 12 weeks</p>
            <h1 id="dashboard-title" class="status-title${statusClass}">${escapeHtml(
              getDashboardHeadline(dashboard),
            )}</h1>
            <p>${escapeHtml(getDashboardDetail(dashboard, status?.detail))}</p>
          </div>
        </div>
        ${renderDashboardScrubber(
          dashboardRange,
          vector,
          dashboardWeekRangeWeeks,
          dashboardMonthRangeMonths,
        )}
        ${renderDashboardSteadinessVisualization(
          dashboardRange,
          dashboard.overall_steadiness,
          vector,
          dashboardWeekRangeWeeks,
          dashboardMonthRangeMonths,
        )}
        ${
          dashboardRange === "month"
            ? renderMonthlyTrendProxyMarkup(dashboard.monthly_trend_proxy)
            : ""
        }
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

function getDashboardHeadline(dashboard: DashboardModel): string {
  if (dashboard.tier === "tier_1" || dashboard.groups.some((group) => group.drifting)) {
    return "Your rhythm has held steady — with one gentle change we're watching.";
  }

  return dashboard.status?.headline ?? "Your rhythm has held steady.";
}

function getDashboardDetail(dashboard: DashboardModel, fallback: string | undefined): string {
  if (dashboard.tier === "tier_1" || dashboard.groups.some((group) => group.drifting)) {
    return "Eleven weeks inside your normal range, and a small shift in writing flow over the last two.";
  }

  return fallback ?? "Your patterns are sitting close to your own usual range.";
}

function renderDashboardScrubber(
  activeRange: DashboardChartRange,
  vector: DailyFeatureVector | undefined,
  weekRangeWeeks: number,
  monthRangeMonths: number,
): string {
  const dailyGroupCount = countPresentDailyGroups(vector);
  const clampedWeekRangeWeeks = getClampedDashboardWeekRangeWeeks(weekRangeWeeks);
  const clampedMonthRangeMonths = getClampedDashboardMonthRangeMonths(monthRangeMonths);
  const summary =
    activeRange === "day"
      ? `today · ${dailyGroupCount} signals`
      : activeRange === "week"
        ? formatDashboardWeekRangeSummary(clampedWeekRangeWeeks)
        : formatDashboardMonthRangeSummary(clampedMonthRangeMonths);
  const options: readonly { range: DashboardChartRange; label: string }[] = [
    { range: "day", label: "Day" },
    { range: "week", label: "Week" },
    { range: "month", label: "Month" },
  ];

  return `
    <div class="dashboard-scrubber" aria-label="Dashboard range">
      ${options
        .map(
          (option) => `
            <button
              class="${option.range === activeRange ? "dashboard-scrubber-active" : ""}"
              type="button"
              aria-pressed="${option.range === activeRange}"
              data-dashboard-range="${option.range}"
            >${escapeHtml(option.label)}</button>
          `,
        )
        .join("")}
      <span>${escapeHtml(summary)}</span>
      ${
        activeRange === "day"
          ? `<button class="dashboard-refresh-button" type="button" data-refresh-latest>Refresh</button>`
          : activeRange === "week"
            ? `<label class="dashboard-range-slider">
              <span>week</span>
              <input
                type="range"
                min="${MIN_DASHBOARD_WEEK_RANGE_WEEKS}"
                max="${MAX_DASHBOARD_WEEK_RANGE_WEEKS}"
                step="1"
                value="${clampedWeekRangeWeeks}"
                aria-label="Adjust dashboard week range"
                data-dashboard-week-range
              />
            </label>`
            : `<label class="dashboard-range-slider">
              <span>month</span>
              <input
                type="range"
                min="${MIN_DASHBOARD_MONTH_RANGE_MONTHS}"
                max="${MAX_DASHBOARD_MONTH_RANGE_MONTHS}"
                step="1"
                value="${clampedMonthRangeMonths}"
                aria-label="Adjust dashboard month range"
                data-dashboard-month-range
              />
            </label>`
      }
    </div>
  `;
}

function renderDashboardSteadinessVisualization(
  range: DashboardChartRange,
  points: readonly SteadinessPoint[],
  vector: DailyFeatureVector | undefined,
  weekRangeWeeks: number,
  monthRangeMonths: number,
): string {
  if (range === "day") {
    return renderDailySteadinessBarChart(vector);
  }

  const trendPoints = windowDashboardSteadinessPoints(
    range,
    points,
    weekRangeWeeks,
    monthRangeMonths,
  );
  return `${renderSteadinessTrendMarkup(trendPoints, points)}${renderDashboardLegend()}`;
}

function renderMonthlyTrendProxyMarkup(proxy: MonthlyTrendProxy): string {
  const score = proxy.proxy_z === null ? "n/a" : formatRawNumber(proxy.proxy_z);
  const window =
    proxy.window_start && proxy.window_end
      ? `${formatShortDate(proxy.window_start)} to ${formatShortDate(proxy.window_end)}`
      : "waiting for scored days";
  return `
    <section class="monthly-proxy" aria-labelledby="monthly-proxy-title">
      <div class="monthly-proxy-heading">
        <div>
          <p class="eyebrow">${escapeHtml(window)} · ${proxy.scored_day_count} scored days</p>
          <h2 id="monthly-proxy-title">${escapeHtml(proxy.label)}</h2>
          <span>${escapeHtml(proxy.interpretation)}</span>
        </div>
        <strong>${escapeHtml(score)}</strong>
      </div>
      <div class="monthly-proxy-groups">
        ${proxy.groups.map(renderMonthlyProxyGroupMarkup).join("")}
      </div>
      <p>${escapeHtml(proxy.usage_note)}</p>
    </section>
  `;
}

function renderMonthlyProxyGroupMarkup(group: MonthlyTrendProxy["groups"][number]): string {
  const value = group.mean_z ?? 0;
  const percent = clamp(Math.abs(value) / 4, 0, 1) * 100;
  const modifier =
    group.mean_z === null
      ? "missing"
      : group.mean_z >= 1
        ? "watch"
        : group.mean_z <= -1
          ? "low"
          : "steady";
  return `
    <article class="monthly-proxy-group monthly-proxy-group-${modifier}">
      <div>
        <span>${escapeHtml(group.label)}</span>
        <strong>${group.mean_z === null ? "n/a" : escapeHtml(formatRawNumber(group.mean_z))}</strong>
      </div>
      <div class="monthly-proxy-track" aria-hidden="true">
        <span style="width: ${round2(percent)}%"></span>
      </div>
      <small>${escapeHtml(group.direction)}</small>
    </article>
  `;
}

function renderDailySteadinessBarChart(vector: DailyFeatureVector | undefined): string {
  const metrics = buildDailyMetricBars(vector);
  const width = 720;
  const height = 278;
  const chartTop = 48;
  const chartBottom = 218;
  const chartLeft = 82;
  const chartRight = 638;
  const barWidth = 66;
  const minScore = 0;
  const maxScore = 100;
  const yForScore = (score: number): number =>
    round2(chartBottom - ((score - minScore) / (maxScore - minScore)) * (chartBottom - chartTop));
  const xForIndex = (index: number): number =>
    round2(chartLeft + ((chartRight - chartLeft) * index) / Math.max(1, metrics.length - 1));

  return `
    <figure class="daily-steadiness-chart">
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Today by daily aggregate feature group">
        <rect class="daily-normal-band" x="24" y="46" width="672" height="64"></rect>
        <text class="daily-normal-label" x="32" y="38">normal range</text>
        ${metrics
          .map((metric, index) => {
            const x = xForIndex(index);
            const y = yForScore(metric.score);
            const barHeight = chartBottom - y;
            return `
              <g class="daily-session daily-session-${metric.hasValue ? "normal" : "missing"}">
                <text class="daily-score-label" x="${x}" y="${y - 8}" text-anchor="middle">${escapeHtml(metric.displayValue)}</text>
                <rect class="daily-score-bar" x="${round2(x - barWidth / 2)}" y="${y}" width="${barWidth}" height="${barHeight}" rx="5"></rect>
                <text class="daily-time-label" x="${x}" y="${chartBottom + 18}" text-anchor="middle">${escapeHtml(metric.label)}</text>
                <text class="daily-activity-label" x="${x}" y="${chartBottom + 32}" text-anchor="middle">${escapeHtml(metric.metricLabel)}</text>
                <text class="daily-direction-label" x="${x}" y="${chartBottom + 45}" text-anchor="middle">${escapeHtml(metric.directionLabel)}</text>
              </g>
            `;
          })
          .join("")}
        <line class="daily-chart-baseline" x1="0" y1="${chartBottom + 48}" x2="${width}" y2="${chartBottom + 48}"></line>
      </svg>
      ${renderDashboardLegend()}
    </figure>
  `;
}

function countPresentDailyGroups(vector: DailyFeatureVector | undefined): number {
  if (!vector) {
    return DAILY_GROUP_METRICS.length;
  }

  return DAILY_GROUP_METRICS.filter((metric) => vector.feature_groups[metric.group]).length;
}

function buildDailyMetricBars(vector: DailyFeatureVector | undefined): Array<{
  label: string;
  metricLabel: string;
  directionLabel: string;
  displayValue: string;
  score: number;
  hasValue: boolean;
}> {
  return DAILY_GROUP_METRICS.map((metric) => {
    const value = vector ? getFeatureNumber(vector, metric.group, metric.metric) : null;
    const hasValue = value !== null;
    return {
      label: metric.label,
      metricLabel: metric.metricLabel,
      directionLabel: formatMetricDirection(metric.direction),
      displayValue: hasValue ? formatMetricBarValue(value, metric.unit) : "no data",
      score: hasValue ? scoreDailyMetricValue(value, metric.direction, metric.reference) : 8,
      hasValue,
    };
  });
}

function scoreDailyMetricValue(
  value: number,
  direction: MetricDirection,
  reference: number,
): number {
  if (reference <= 0) {
    return 50;
  }

  const ratio =
    direction === "higher_worse" ? reference / Math.max(value, 0.001) : value / reference;
  return Math.round(clamp(ratio * 90, 8, 96));
}

function formatMetricBarValue(value: number, unit: string): string {
  const formatted = value >= 100 ? Math.round(value).toString() : formatRawNumber(value);
  return unit ? `${formatted} ${unit}` : formatted;
}

function formatMetricDirection(direction: MetricDirection): string {
  return direction === "higher_worse" ? "higher worse" : "lower worse";
}

function renderDashboardLegend(): string {
  return `
    <div class="dashboard-chart-legend" aria-label="Chart legend">
      <span><i class="legend-line"></i>steadiness</span>
      <span><i class="legend-band"></i>your normal range</span>
      <span><i class="legend-recent"></i>recent change</span>
      <span><i class="legend-projected"></i>projected trend</span>
    </div>
  `;
}

function getClampedDashboardWeekRangeWeeks(weeks: number): number {
  if (!Number.isFinite(weeks)) {
    return DEFAULT_DASHBOARD_WEEK_RANGE_WEEKS;
  }

  return clamp(Math.round(weeks), MIN_DASHBOARD_WEEK_RANGE_WEEKS, MAX_DASHBOARD_WEEK_RANGE_WEEKS);
}

function getClampedDashboardMonthRangeMonths(months: number): number {
  if (!Number.isFinite(months)) {
    return DEFAULT_DASHBOARD_MONTH_RANGE_MONTHS;
  }

  return clamp(
    Math.round(months),
    MIN_DASHBOARD_MONTH_RANGE_MONTHS,
    MAX_DASHBOARD_MONTH_RANGE_MONTHS,
  );
}

function formatDashboardWeekRangeSummary(weeks: number): string {
  return weeks === 1 ? "this week" : `last ${weeks} weeks`;
}

function formatDashboardMonthRangeSummary(months: number): string {
  return months === 1 ? "this month" : `last ${months} months`;
}

function windowDashboardSteadinessPoints(
  range: Exclude<DashboardChartRange, "day">,
  points: readonly SteadinessPoint[],
  weekRangeWeeks: number,
  monthRangeMonths: number,
): SteadinessPoint[] {
  const lastPoint = points.at(-1);
  if (!lastPoint) {
    return [];
  }

  const lastDate = new Date(`${lastPoint.date}T00:00:00Z`);
  const cutoff =
    range === "week"
      ? lastDate.getTime() - getClampedDashboardWeekRangeWeeks(weekRangeWeeks) * 7 * 86_400_000
      : monthCutoffTime(lastDate, getClampedDashboardMonthRangeMonths(monthRangeMonths));
  return points.filter((point) => Date.parse(`${point.date}T00:00:00Z`) >= cutoff);
}

function monthCutoffTime(lastDate: Date, monthRangeMonths: number): number {
  const cutoff = new Date(lastDate);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - monthRangeMonths);
  return cutoff.getTime();
}

function renderDomainCardGridMarkup(
  groups: readonly DashboardGroup[],
  historyVectors: readonly DailyFeatureVector[] | undefined,
): string {
  const summaries = summarizeDomainCards(
    groups.filter((group) => group.key !== "usage"),
    historyVectors ?? [],
  );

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
  dashboardRange: DashboardChartRange,
  dashboardWeekRangeWeeks: number,
  dashboardMonthRangeMonths: number,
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
            <p class="eyebrow">Overall steadiness · last 12 weeks</p>
            <h1 id="dashboard-title">Your rhythm has held steady.</h1>
            <p>Most signals are inside your normal range. A richer trend will appear as daily summaries arrive.</p>
          </div>
        </div>
        ${renderDashboardScrubber(
          dashboardRange,
          vector,
          dashboardWeekRangeWeeks,
          dashboardMonthRangeMonths,
        )}
        ${
          dashboardRange === "day"
            ? renderDashboardSteadinessVisualization(
                dashboardRange,
                [],
                vector,
                dashboardWeekRangeWeeks,
                dashboardMonthRangeMonths,
              )
            : renderEmptyState(
                "No history data yet. Your weekly and monthly steadiness trend appears once enough daily summaries are saved.",
              )
        }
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
    dashboardRange: "day",
    dashboardWeekRangeWeeks: DEFAULT_DASHBOARD_WEEK_RANGE_WEEKS,
    dashboardMonthRangeMonths: DEFAULT_DASHBOARD_MONTH_RANGE_MONTHS,
    language: "en",
    liveStats: EMPTY_LIVE_STATS,
    liveWidgetMinimized: false,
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
        renderDashboard(root, decision);
      } else {
        mountConsentGate(
          root,
          consentBridge,
          (grantedDecision) => renderDashboard(root, grantedDecision),
          decision.status === "declined",
        );
      }
    })
    .catch(() => {
      renderDashboard(root);
    });
}

function getConsentDisplayName(decision: {
  setup_profile?: { display_name?: string };
}): string | undefined {
  const displayName = decision.setup_profile?.display_name?.trim();
  return displayName || undefined;
}

function getConsentBridge(): ConsentBridge | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.cognitiveFingerprint?.consent;
}

export function renderDashboard(
  root: HTMLElement,
  initialDecision?: { setup_profile?: ConsentSetupProfile },
): void {
  const state: DashboardState = {
    displayName: getConsentDisplayName(initialDecision ?? {}) ?? getProfileDisplayName(),
    ...(initialDecision?.setup_profile ? { setupProfile: initialDecision.setup_profile } : {}),
    currentView: "dashboard",
    theme: getStoredTheme(),
    language: getStoredLanguage(),
    historyRange: "all",
    dashboardRange: "day",
    dashboardWeekRangeWeeks: DEFAULT_DASHBOARD_WEEK_RANGE_WEEKS,
    dashboardMonthRangeMonths: DEFAULT_DASHBOARD_MONTH_RANGE_MONTHS,
    liveStats: EMPTY_LIVE_STATS,
    liveWidgetMinimized: false,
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
    <strong>${vector ? "Today's summary is saved" : "No summary saved yet"}</strong>
  `;
}

function renderShell(state: DashboardState): string {
  return `
    <main class="app-frame">
      <aside class="app-sidebar" aria-label="${t(state.language, "ariaSections")}">
        <div class="sidebar-brand">
          <img class="brand-mark sidebar-logo" src="${logoUrl}" alt="" />
          <strong>${t(state.language, "aggregateViewer")}</strong>
        </div>
        ${renderSidebarNav(state.currentView, state.language)}
        ${renderSidebarWeekNote(state)}
        <div class="sidebar-profile">
          <span>${escapeHtml(displayInitial(state.displayName))}</span>
          <div>
            <strong>${escapeHtml(displayProfileName(state.displayName))}</strong>
            <small>this device</small>
          </div>
        </div>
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
      </section>
    </main>
  `;
}

function renderSidebarWeekNote(state: DashboardState): string {
  const note = getSidebarWeekNote(state);
  return `
        <div class="sidebar-week-note">
          <strong>${escapeHtml(note.title)}</strong>
          <span>${escapeHtml(note.detail)}</span>
        </div>
  `;
}

function getSidebarWeekNote(state: DashboardState): { title: string; detail: string } {
  const dashboard = state.dashboard;
  const caregiverName =
    dashboard?.caregiver_disclosure.shared && dashboard.caregiver_disclosure.display_name
      ? dashboard.caregiver_disclosure.display_name
      : undefined;
  const summaryAudience = caregiverName ? `you and ${caregiverName}` : "you";

  if (!dashboard) {
    return {
      title: "Waiting for saved data",
      detail: "This weekly note updates after the latest saved summary is loaded.",
    };
  }

  if (dashboard.calibrating) {
    const total = dashboard.baseline_usable_days;
    const day = Math.min(dashboard.usable_day_count, total);
    return {
      title: "Still learning your rhythm",
      detail: `${day} of ${total} usable baseline days are complete.`,
    };
  }

  if (dashboard.tier === "tier_1" || dashboard.groups.some((group) => group.drifting)) {
    const signal =
      dashboard.groups.find((group) => group.drifting)?.label.toLowerCase() ?? "one signal";
    return {
      title: "One gentle change",
      detail: `Your ${signal} is being watched calmly. The weekly summary is for ${summaryAudience}.`,
    };
  }

  return {
    title: "This week looked steady",
    detail: `Your weekly summary is ready for ${summaryAudience}.`,
  };
}

function renderSidebarNav(activeView: ViewMode, language: LanguageCode): string {
  const visibleItems = activeView === "dashboard" ? NAV_ITEMS : NAV_ITEMS;

  return `
    <nav class="sidebar-nav">
      ${visibleItems
        .map((item) => {
          return `
          <button class="sidebar-item ${activeView === item.view ? "sidebar-item-active" : ""}" type="button" data-view="${item.view}">
            <span class="sidebar-dot"></span>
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
    return renderHistoryView(
      state.liveStats,
      state.language,
      state.operationStatus,
      state.latestVector,
    );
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
    state.dashboardRange,
    state.liveWidgetPosition,
    state.dashboardWeekRangeWeeks,
    state.dashboardMonthRangeMonths,
    state.setupProfile,
    state.settingsCaregiver?.name,
    state.theme,
    state.liveWidgetMinimized,
  );
}

function renderDeveloperView(state: DashboardState): string {
  const caregiver = getSettingsCaregiverSummary(state);
  return `
    <section class="developer-layout">
      <section class="panel settings-note settings-card" aria-label="User settings">
        <div>
          <p class="eyebrow">Settings</p>
          <h2>User</h2>
          <p class="panel-note">
            Manage the profile for this device, move your setup to another device, or reset the
            app so it starts again from consent.
          </p>
        </div>
        <dl class="settings-facts">
          <div>
            <dt>Username</dt>
            <dd>${escapeHtml(displayProfileName(state.displayName))}</dd>
          </div>
          <div>
            <dt>Device</dt>
            <dd>This Windows device</dd>
          </div>
        </dl>
        <div class="settings-actions">
          <button class="secondary-action" type="button" data-settings-export>Export setup</button>
          <button class="secondary-action" type="button" data-settings-import>Import setup</button>
          <button class="danger-action" type="button" data-reset-application>Reset application</button>
        </div>
        <p class="settings-warning">
          Reset clears local summaries, this device identity, and the consent choice saved on this
          computer. The next start will show the consent page again.
        </p>
      </section>
      <section class="panel settings-note settings-card" aria-label="Caregiver settings">
        <div>
          <p class="eyebrow">Settings</p>
          <h2>Caregivers</h2>
          <p class="panel-note">
            Invite or resend access for the caregiver saved during consent. They only see the same
            calm dashboard summary.
          </p>
        </div>
        <dl class="settings-facts">
          <div>
            <dt>Current access</dt>
            <dd>${escapeHtml(caregiver.name)}</dd>
          </div>
          <div>
            <dt>Email</dt>
            <dd>${escapeHtml(caregiver.email)}</dd>
          </div>
        </dl>
        <div class="settings-invite-fields" aria-label="Invite caregiver">
          <label>
            <span>Caregiver name</span>
            <input data-caregiver-name type="text" placeholder="Family member" />
          </label>
          <label>
            <span>Caregiver email</span>
            <input data-caregiver-email type="email" placeholder="name@example.com" />
          </label>
        </div>
        <div class="settings-actions">
          <button class="primary-action" type="button" data-send-caregiver-invite>
            ${caregiver.hasStoredInvite ? "Resend invite" : "Send invite"}
          </button>
          <button class="secondary-action" type="button" data-refresh-latest>Refresh dashboard</button>
        </div>
      </section>
    </section>
  `;
}

function getSettingsCaregiverSummary(state: DashboardState): {
  name: string;
  email: string;
  hasStoredInvite: boolean;
} {
  const setupCaregiver = state.setupProfile?.caregiver;
  const sharedName = state.dashboard?.caregiver_disclosure.shared
    ? state.dashboard.caregiver_disclosure.display_name
    : undefined;
  const invited = state.settingsCaregiver;
  const name =
    invited?.name ?? setupCaregiver?.display_name ?? sharedName ?? "No caregiver invited yet";
  const email =
    invited?.email ?? setupCaregiver?.email ?? "Add a caregiver during consent, then resend here.";
  return {
    name,
    email,
    hasStoredInvite: Boolean(invited ?? setupCaregiver),
  };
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
  const caregiverNameInput = root.querySelector<HTMLInputElement>("[data-caregiver-name]");
  const caregiverEmailInput = root.querySelector<HTMLInputElement>("[data-caregiver-email]");
  const resetApplicationButton = root.querySelector<HTMLButtonElement>("[data-reset-application]");
  const exportButton = root.querySelector<HTMLButtonElement>("[data-settings-export]");
  const importButton = root.querySelector<HTMLButtonElement>("[data-settings-import]");
  // The theme and language controls appear both in the shell topbar and inside the
  // dashboard overview (where the topbar is hidden), so wire every instance.
  const themeButtons = root.querySelectorAll<HTMLButtonElement>("[data-theme-toggle]");
  const languageSelects = root.querySelectorAll<HTMLSelectElement>("[data-language-select]");
  const dashboardWeekRangeInput = root.querySelector<HTMLInputElement>(
    "[data-dashboard-week-range]",
  );
  const dashboardMonthRangeInput = root.querySelector<HTMLInputElement>(
    "[data-dashboard-month-range]",
  );

  for (const languageSelect of languageSelects) {
    languageSelect.addEventListener("change", () => {
      if (!isLanguageCode(languageSelect.value)) {
        return;
      }
      state.language = languageSelect.value;
      storeLanguage(state.language);
      render();
    });
  }

  for (const themeButton of themeButtons) {
    themeButton.addEventListener("click", () => {
      state.theme = getNextTheme(state.theme);
      storeTheme(state.theme);
      render();
    });
  }

  flushButton?.addEventListener("click", () => {
    void (async () => {
      state.operationStatus = "Saving today's summary";
      render();
      try {
        await bridge?.flushNow();
        await loadLatestVector(state, render);
        await loadDashboard(state, render);
        await loadHistoryVectors(state, render);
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
        const typedEmail = caregiverEmailInput?.value.trim();
        if (typedEmail) {
          const typedName = caregiverNameInput?.value.trim() ?? "";
          const invite = await bridge?.inviteCaregiver?.({
            caregiver_email: typedEmail,
            display_name: state.displayName,
            caregiver_name: typedName,
          });
          if (invite?.accepted) {
            state.settingsCaregiver = {
              name: typedName || "Caregiver",
              email: typedEmail,
            };
          }
          state.operationStatus = invite?.accepted
            ? "Caregiver magic-link email sent"
            : "Caregiver email unavailable";
        } else {
          const invite = await consentBridge?.sendCaregiverInvite();
          state.operationStatus = invite?.accepted
            ? "Caregiver magic-link email sent"
            : (invite?.error ?? "Caregiver email unavailable");
        }
      } catch (error) {
        state.operationStatus = formatOperationError("Caregiver email failed", error);
      }
      render();
    })();
  });

  resetApplicationButton?.addEventListener("click", () => {
    void (async () => {
      const confirmed = await confirmWithUser(
        "Reset Cognitive Fingerprint on this device? This clears local summaries, this device identity, and saved consent. The consent page will show again next time.",
      );
      if (!confirmed) {
        return;
      }

      state.operationStatus = "Resetting application";
      render();
      try {
        await consentBridge?.resetApplication();
        window.localStorage.removeItem("cognitive-fingerprint-theme");
        window.localStorage.removeItem("cognitive-fingerprint-language");
        stopLiveStatsPanel();
        renderApp(root);
      } catch (error) {
        state.operationStatus = formatOperationError("Reset unavailable", error);
        render();
      }
    })();
  });

  exportButton?.addEventListener("click", () => {
    state.operationStatus = "Export setup is not available in this build yet";
    render();
  });

  importButton?.addEventListener("click", () => {
    state.operationStatus = "Import setup is not available in this build yet";
    render();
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

  for (const button of root.querySelectorAll<HTMLButtonElement>("[data-dashboard-range]")) {
    button.addEventListener("click", () => {
      const range = button.dataset.dashboardRange;
      if (isDashboardChartRange(range)) {
        state.dashboardRange = range;
        render();
      }
    });
  }

  dashboardWeekRangeInput?.addEventListener("change", () => {
    state.dashboardWeekRangeWeeks = getClampedDashboardWeekRangeWeeks(
      Number(dashboardWeekRangeInput.value),
    );
    render();
  });

  dashboardMonthRangeInput?.addEventListener("change", () => {
    state.dashboardMonthRangeMonths = getClampedDashboardMonthRangeMonths(
      Number(dashboardMonthRangeInput.value),
    );
    render();
  });

  bindLiveStatsDrag(root, state, render);
}

function updateDynamicPanels(root: HTMLElement, state: DashboardState): void {
  const heroStatus = root.querySelector<HTMLElement>("[data-hero-status]");
  if (heroStatus) {
    heroStatus.innerHTML = renderHeroStatus(state.latestVector, state.liveStats);
  }

  for (const liveStatsContent of root.querySelectorAll<HTMLElement>("[data-live-stats-content]")) {
    liveStatsContent.innerHTML = renderLiveStatsMarkup(state.liveStats, state.language);
  }
}

function bindLiveStatsDrag(root: HTMLElement, state: DashboardState, render: () => void): void {
  const widget = root.querySelector<HTMLElement>("[data-live-widget]");
  const handle = root.querySelector<HTMLElement>("[data-live-stats-drag-handle]");
  const minimizeButton = root.querySelector<HTMLButtonElement>("[data-live-stats-minimize]");
  if (!widget || !handle) {
    return;
  }

  minimizeButton?.addEventListener("click", () => {
    state.liveWidgetMinimized = !state.liveWidgetMinimized;
    render();
  });

  widget.addEventListener("click", (event) => {
    if (
      !state.liveWidgetMinimized ||
      (event.target instanceof Element && event.target.closest("button"))
    ) {
      return;
    }

    state.liveWidgetMinimized = false;
    render();
  });

  handle.addEventListener("pointerdown", (event) => {
    if (window.getComputedStyle(widget).position !== "fixed") {
      return;
    }

    event.preventDefault();
    const widgetRect = widget.getBoundingClientRect();
    const shiftX = event.clientX - widgetRect.left;
    const shiftY = event.clientY - widgetRect.top;

    handle.setPointerCapture(event.pointerId);

    const onPointerMove = (moveEvent: PointerEvent): void => {
      const currentRect = widget.getBoundingClientRect();
      const bounds =
        root.querySelector<HTMLElement>(".app-main-dashboard")?.getBoundingClientRect() ??
        document.documentElement.getBoundingClientRect();
      const minLeft = Math.max(8, bounds.left + 8);
      const minTop = Math.max(8, bounds.top + 8);
      const maxLeft = Math.max(
        minLeft,
        Math.min(window.innerWidth, bounds.right) - currentRect.width - 8,
      );
      const maxTop = Math.max(
        minTop,
        Math.min(window.innerHeight, bounds.bottom) - currentRect.height - 8,
      );

      state.liveWidgetPosition = {
        left: clamp(moveEvent.clientX - shiftX, minLeft, maxLeft),
        top: clamp(moveEvent.clientY - shiftY, minTop, maxTop),
      };
      applyLiveWidgetPosition(widget, state.liveWidgetPosition);
    };

    const onPointerUp = (): void => {
      handle.removeEventListener("pointermove", onPointerMove);
      handle.removeEventListener("pointerup", onPointerUp);
      handle.removeEventListener("pointercancel", onPointerUp);
      if (handle.hasPointerCapture(event.pointerId)) {
        handle.releasePointerCapture(event.pointerId);
      }
    };

    handle.addEventListener("pointermove", onPointerMove);
    handle.addEventListener("pointerup", onPointerUp);
    handle.addEventListener("pointercancel", onPointerUp);
  });
}

function renderWatchStatusCard(
  dashboard: DashboardModel | undefined,
  setupProfile: ConsentSetupProfile | undefined,
  invitedCaregiverName?: string,
): string {
  const driftingGroup = dashboard?.groups.find((group) => group.drifting);
  const caregiverName = getCaregiverDisplayName(dashboard, setupProfile, invitedCaregiverName);
  const audience = caregiverName
    ? `${caregiverName} can see this too`
    : "only you can see this for now";
  const signal = driftingGroup?.label.toLowerCase() ?? "writing flow";
  return `
    <section class="watch-card" aria-labelledby="watch-card-title">
      <div class="watch-icon">C</div>
      <div>
        <h2 id="watch-card-title">We're keeping an eye on it</h2>
        <p>
          One pattern — your ${escapeHtml(signal)} — has drifted gently from your normal
          for about two weeks. This isn't a diagnosis; stress, sleep, or a busy fortnight
          can do the same. We'll only reach out if it keeps going.
        </p>
        <small>tier 1 · soft watch · ${escapeHtml(audience)}</small>
      </div>
    </section>
  `;
}

function renderSharingCard(
  dashboard: DashboardModel | undefined,
  setupProfile: ConsentSetupProfile | undefined,
  invitedCaregiverName?: string,
): string {
  const name = getCaregiverDisplayName(dashboard, setupProfile, invitedCaregiverName);
  return `
    <section class="sharing-panel">
      <div class="circle-icon">S</div>
      <div>
        <p class="eyebrow">Who can see this</p>
        <h2>${escapeHtml(name ?? "No caregiver invited yet")}</h2>
        <span>${name ? "Added during setup" : "Only you can see this"}</span>
        <p>${
          name
            ? "You both get a short email summary each week. You can remove access anytime."
            : "Add a caregiver from Settings when you want someone trusted to receive summaries."
        }</p>
      </div>
      <div class="sharing-actions">
        <button class="secondary-action" type="button" data-send-caregiver-invite>Send Email</button>
      </div>
    </section>
  `;
}

function getCaregiverDisplayName(
  dashboard: DashboardModel | undefined,
  setupProfile: ConsentSetupProfile | undefined,
  invitedCaregiverName?: string,
): string | undefined {
  const invitedName = invitedCaregiverName?.trim() ?? "";
  const sharedName =
    dashboard?.caregiver_disclosure.shared && dashboard.caregiver_disclosure.display_name
      ? dashboard.caregiver_disclosure.display_name.trim()
      : "";
  const setupName = setupProfile?.caregiver?.sharing_consent
    ? setupProfile.caregiver.display_name.trim()
    : "";

  return invitedName || sharedName || setupName || undefined;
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

function renderFeatureGroups(vector: DailyFeatureVector): string {
  const groupOrder = ["keystroke", "mouse", "usage", "linguistic"] as const;
  const groups = groupOrder.flatMap((groupName) => {
    const values = vector.feature_groups[groupName];
    return values ? [[groupName, values] as const] : [];
  });
  if (groups.length === 0) {
    return renderEmptyState("No feature groups returned");
  }

  return `
    <div class="summary-dropdown-list">
      ${groups
        .map(
          ([groupName, values]) => `
            <details class="summary-dropdown">
              <summary>
                <span>${escapeHtml(getFeatureGroupLabel(groupName))}</span>
                <small>${Object.keys(values).length} signals</small>
              </summary>
              ${renderSignalRows(values)}
            </details>
          `,
        )
        .join("")}
    </div>
  `;
}

function renderSignalRows(values: Record<string, number>): string {
  const rows = Object.entries(values);
  if (rows.length === 0) {
    return `<p class="empty-inline">No signals yet</p>`;
  }

  return `
    <dl class="signal-list">
      ${rows
        .map(
          ([key, value]) => `
            <div class="signal-row">
              <dt>${escapeHtml(getFeatureFieldLabel(key))}</dt>
              <dd>${escapeHtml(formatSignalValue(key, value))}</dd>
            </div>
          `,
        )
        .join("")}
    </dl>
  `;
}

function getFeatureGroupLabel(groupName: string): string {
  return FEATURE_GROUP_LABELS[groupName] ?? toTitleLabel(groupName);
}

function getFeatureFieldLabel(fieldName: string): string {
  return FEATURE_FIELD_LABELS[fieldName] ?? toTitleLabel(fieldName);
}

function formatSignalValue(fieldName: string, value: number): string {
  const formatted = formatRawNumber(value);
  const unit = FEATURE_FIELD_UNITS[fieldName];
  return unit ? `${formatted} ${unit}` : formatted;
}

function toTitleLabel(value: string): string {
  return value
    .split("_")
    .filter(Boolean)
    .map((word) => `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`)
    .join(" ");
}

export function renderDetectionRulesView(): string {
  return `
    <section class="rules-layout measurement-layout" aria-labelledby="measurement-title">
      <section class="panel measurement-hero-panel">
        <div class="measurement-hero-copy">
          <p class="eyebrow">How it is measured</p>
          <h1 id="measurement-title">We compare today with your own usual rhythm.</h1>
          <p>
            The app does not score you against other people. It learns a private baseline from
            usable days, then checks whether today's aggregate patterns are gently outside that
            usual range.
          </p>
        </div>
        <div class="measurement-summary-card" aria-label="Measurement summary">
          <span>Today's signals</span>
          <strong>typing + mouse + usage + writing</strong>
          <p>Only anonymous numbers are used. Typed words, key sequences, and mouse coordinates are never stored.</p>
        </div>
      </section>

      <section class="panel">
        <div class="section-heading measurement-section-heading">
          <div>
            <p class="eyebrow">The calculation</p>
            <h2>From daily activity to the steadiness line</h2>
          </div>
        </div>
        <div class="measurement-flow">
          ${renderMeasurementStep(
            "01",
            "Learn your baseline",
            `After about ${DETECTION_RULES.baseline.baselineUsableDays} usable days, the app has a personal reference range for each signal.`,
          )}
          ${renderMeasurementStep(
            "02",
            "Compare today to usual",
            "Each daily number is converted into a distance-from-usual value. Near zero means close to your normal pattern.",
          )}
          ${renderMeasurementStep(
            "03",
            "Point changes the same way",
            "Some signals are higher-when-unusual, others are lower-when-unusual. The app flips the direction so a bigger value always means further from usual.",
          )}
          ${renderMeasurementStep(
            "04",
            "Pool the usable signals",
            "Extreme one-off values are softened, missing or low-use days are skipped, and the eligible signals are averaged together.",
          )}
          ${renderMeasurementStep(
            "05",
            "Account for usage",
            "When configured, broad changes in computer use are separated from typing, mouse, and writing rhythm so a quiet day is not treated as decline.",
          )}
          ${renderMeasurementStep(
            "06",
            "Look for persistence",
            "The dashboard watches for a sustained pattern over days. A temporary dip that recovers is shown calmly and is not flagged.",
          )}
        </div>
      </section>

      <section class="panel">
        <div class="section-heading measurement-section-heading">
          <div>
            <p class="eyebrow">What goes into it</p>
            <h2>The four signal areas</h2>
          </div>
        </div>
        <div class="measurement-signal-grid">
          ${renderMeasurementSignalCard(
            "Typing rhythm",
            "Timing patterns such as pace, pauses, and corrections.",
            "The words you type are never read or stored.",
          )}
          ${renderMeasurementSignalCard(
            "Mouse steadiness",
            "Movement speed, pauses, clicks, and path smoothness.",
            "Raw coordinates stay on this computer.",
          )}
          ${renderMeasurementSignalCard(
            "Daily usage",
            "Active minutes, session shape, and broad routine changes.",
            "Low-use days are treated carefully as missing or context.",
          )}
          ${renderMeasurementSignalCard(
            "Writing clarity",
            "Numeric language patterns such as idea density and self-correction rate.",
            "Only aggregate counts leave the local text buffer.",
          )}
        </div>
      </section>

      <section class="panel measurement-bottom-grid">
        <article class="measurement-explain-card">
          <p class="eyebrow">What the line means</p>
          <h2>Overall steadiness is a pooled distance from your usual range.</h2>
          <p>
            The green band is where your own past patterns usually sit. The dark line shows the
            daily pooled value. Orange means the recent value is outside that usual band, and a
            dotted orange line shows where the current direction would go if it continued.
          </p>
        </article>
        <article class="measurement-explain-card">
          <p class="eyebrow">What it does not mean</p>
          <h2>This is not a diagnosis.</h2>
          <p>
            Stress, sleep, travel, illness, or a busy week can change these patterns. The app uses
            sustained drift only as a gentle reason to keep an eye on things or start a conversation.
          </p>
        </article>
        <div class="measurement-privacy-strip">
          <strong>Private by design</strong>
          <span>Raw text, key sequences, private window titles, and mouse coordinates are not uploaded.</span>
        </div>
      </section>
    </section>
  `;
}

function renderMeasurementStep(index: string, title: string, text: string): string {
  return `
    <article class="measurement-step">
      <strong>${escapeHtml(index)}</strong>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(text)}</p>
    </article>
  `;
}

function renderMeasurementSignalCard(title: string, text: string, note: string): string {
  return `
    <article class="measurement-signal-card">
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(text)}</p>
      <span>${escapeHtml(note)}</span>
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

function isDashboardChartRange(value: string | undefined): value is DashboardChartRange {
  return value === "day" || value === "week" || value === "month";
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
  stats: LiveStatsSnapshot,
  language: LanguageCode = "en",
  operationStatus = "Waiting for API data",
  vector?: DailyFeatureVector,
): string {
  return `
    <section class="live-activity-view" aria-labelledby="live-activity-title">
      <h2 class="sr-only" id="live-activity-title">Live activity</h2>
      <section class="panel live-stats live-stats-expanded" aria-labelledby="live-activity-title" data-live-stats-panel>
        <div data-live-stats-content>
          ${renderLiveStatsMarkup(stats, language)}
        </div>
      </section>
      <section class="panel live-activity-details" aria-label="Live aggregate details">
        <article>
          <p>Movement updates</p>
          <strong>${stats.mouseMovementCount.toLocaleString("en-US")}</strong>
        </article>
        <article>
          <p>Resting pauses</p>
          <strong>${stats.mousePauseCount.toLocaleString("en-US")}</strong>
        </article>
        <article>
          <p>Click rhythm</p>
          <strong>${formatMetricValue(stats.clickRatePerMin, "per min")}</strong>
        </article>
      </section>
      ${renderLiveActivityMaintenanceControls(language, operationStatus)}
      <div class="live-activity-saved-summary" data-dashboard-content>
        ${vector ? renderDailyFeatureMarkup(vector, language) : renderEmptyState(t(language, "noStoredVectorLoaded"))}
      </div>
    </section>
  `;
}

function renderLiveActivityMaintenanceControls(
  language: LanguageCode,
  operationStatus: string,
): string {
  return `
    <section class="panel live-activity-maintenance" aria-label="${t(language, "dailyFeatureControls")}">
      <div>
        <p class="eyebrow">Saved summary</p>
        <strong>${escapeHtml(operationStatus)}</strong>
      </div>
      <div class="live-activity-actions">
        <button class="primary-action" type="button" data-flush-now>Flush now</button>
        <button class="secondary-action" type="button" data-refresh-latest>${t(language, "refreshSavedData")}</button>
      </div>
    </section>
  `;
}

function renderSteadinessTrendMarkup(
  points: readonly SteadinessPoint[],
  normalRangeSource: readonly SteadinessPoint[] = points,
): string {
  const scoredValues = points.flatMap((point) =>
    point.composite_z === null ? [] : [point.composite_z],
  );
  if (scoredValues.length === 0) {
    return renderEmptyState("No scored days in this range yet.");
  }

  const width = 720;
  const height = 280;
  const paddingLeft = 42;
  const paddingRight = 20;
  const paddingTop = 30;
  const paddingBottom = 54;
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;
  const normalBand = getLenientNormalRangeBand(normalRangeSource);
  const minValue = Math.min(normalBand.min, -1.45, ...scoredValues);
  const maxValue = Math.max(normalBand.max, 1.55, ...scoredValues);
  const valueRange = maxValue - minValue || 1;
  const xForIndex = (index: number): number =>
    round2(paddingLeft + (chartWidth * index) / Math.max(1, points.length - 1));
  const yForValue = (value: number): number =>
    round2(paddingTop + chartHeight * (1 - (value - minValue) / valueRange));

  const scoredPoints = points
    .map((point, index) => ({ point, index }))
    .filter(
      (entry): entry is { point: SteadinessPoint & { composite_z: number }; index: number } =>
        entry.point.composite_z !== null,
    );
  const isRecentChangePoint = (point: SteadinessPoint): boolean =>
    point.composite_z !== null && (point.tier > 0 || point.composite_z > normalBand.max);

  // Consecutive scored days form line segments; unscored days break the line.
  const segments: Array<{ points: string; watch: boolean }> = [];
  let segment: string[] = [];
  let segmentWatch = false;
  const pushSegment = (): void => {
    if (segment.length > 1) {
      segments.push({ points: segment.join(" "), watch: segmentWatch });
    }
  };
  points.forEach((point, index) => {
    if (point.composite_z === null) {
      pushSegment();
      segment = [];
      segmentWatch = false;
      return;
    }

    const coordinate = `${xForIndex(index)},${yForValue(point.composite_z)}`;
    const pointWatch = isRecentChangePoint(point);
    if (segment.length > 0 && pointWatch !== segmentWatch) {
      const previousCoordinate = segment.at(-1);
      pushSegment();
      segment = previousCoordinate ? [previousCoordinate, coordinate] : [coordinate];
      segmentWatch = pointWatch;
      return;
    }

    if (segment.length === 0) {
      segmentWatch = pointWatch;
    }
    segment.push(coordinate);
  });
  pushSegment();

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
  const bandTop = yForValue(normalBand.max);
  const bandHeight = round2(yForValue(normalBand.min) - bandTop);
  const lastScored = scoredPoints.at(-1);
  const firstWatch = scoredPoints.find((entry) => isRecentChangePoint(entry.point));
  const projection =
    lastScored && firstWatch
      ? renderProjectionLine(lastScored, width, paddingRight, xForIndex, yForValue, maxValue)
      : "";
  const recentShade =
    firstWatch && lastScored
      ? `<rect class="steadiness-recent-zone" x="${xForIndex(firstWatch.index)}" y="${paddingTop}" width="${round2(
          width - paddingRight - xForIndex(firstWatch.index),
        )}" height="${chartHeight}"></rect>`
      : "";
  return `
    <svg class="steadiness-trend" viewBox="0 0 ${width} ${height}" role="img" aria-label="Overall steadiness: distance from your usual pattern over time">
      <rect class="steadiness-band" x="${paddingLeft}" y="${bandTop}" width="${chartWidth}" height="${bandHeight}"></rect>
      ${recentShade}
      <line class="steadiness-usual" x1="${paddingLeft}" y1="${usualY}" x2="${width - paddingRight}" y2="${usualY}"></line>
      <line class="steadiness-grid-line" x1="${paddingLeft}" y1="${yForValue(1.45)}" x2="${width - paddingRight}" y2="${yForValue(1.45)}"></line>
      <line class="steadiness-grid-line" x1="${paddingLeft}" y1="${yForValue(-1.2)}" x2="${width - paddingRight}" y2="${yForValue(-1.2)}"></line>
      <text class="steadiness-normal-label" x="${paddingLeft + 8}" y="${bandTop + 13}">normal range</text>
      ${segments
        .map(
          (segment) =>
            `<polyline class="steadiness-line ${segment.watch ? "steadiness-line-recent" : ""}" points="${segment.points}"></polyline>`,
        )
        .join("")}
      ${dots}
      ${projection}
      ${
        projection
          ? `<text class="steadiness-projection-label" x="${width - paddingRight - 96}" y="${height - paddingBottom - 2}">if this continues</text>`
          : ""
      }
      ${renderSteadinessTicks(points, xForIndex, height, paddingBottom)}
    </svg>
  `;
}

function getLenientNormalRangeBand(points: readonly SteadinessPoint[]): {
  min: number;
  max: number;
} {
  const steadyValues = points
    .flatMap((point) =>
      point.composite_z !== null && point.tier === 0 && point.composite_z <= 1
        ? [point.composite_z]
        : [],
    )
    .slice(-120);
  const values =
    steadyValues.length >= 3
      ? steadyValues
      : points
          .flatMap((point) => (point.composite_z === null ? [] : [point.composite_z]))
          .slice(-120);

  if (values.length === 0) {
    return { min: -1, max: 1 };
  }

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const leniency = Math.max(0.35, (rawMax - rawMin) * 0.3);
  return {
    min: round2(rawMin - leniency),
    max: round2(rawMax + leniency),
  };
}

function renderProjectionLine(
  lastScored: { point: SteadinessPoint & { composite_z: number }; index: number },
  width: number,
  paddingRight: number,
  xForIndex: (index: number) => number,
  yForValue: (value: number) => number,
  maxValue: number,
): string {
  const projectedY = yForValue(Math.min(maxValue, lastScored.point.composite_z + 0.85));
  return `
    <line
      class="steadiness-projection-line"
      x1="${xForIndex(lastScored.index)}"
      y1="${yForValue(lastScored.point.composite_z)}"
      x2="${width - paddingRight}"
      y2="${projectedY}"
    ></line>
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
  const statusLabel = domain.drifting ? "recent change" : "steady";
  const detail =
    domain.key === "keystroke"
      ? "Steady. Right inside your usual pace."
      : domain.key === "mouse"
        ? "Smooth and even, as it has been."
        : domain.key === "linguistic"
          ? "A little more variable these past two weeks."
          : domain.description;
  return `
    <article class="steadiness-domain-card steadiness-domain-card-${domain.drifting ? "watch" : "steady"}">
      <div>
        <p class="domain-eyebrow">${escapeHtml(getDomainEyebrow(domain.key))}</p>
        <div class="domain-card-heading">
          <h2>${escapeHtml(domain.title)}</h2>
          <span class="domain-dot" aria-hidden="true"></span>
        </div>
      </div>
      <strong class="domain-status domain-status-${domain.drifting ? "watch" : "steady"}">${statusLabel}</strong>
      ${
        domain.points.length > 1
          ? renderDomainSparkline(domain.points, `${domain.title} trend`)
          : renderToneSparkline(domain.drifting ? "watch" : "good")
      }
      <span>${escapeHtml(detail)}</span>
    </article>
  `;
}

function getDomainEyebrow(key: string): string {
  if (key === "keystroke") {
    return "Flight-time · hold-time";
  }
  if (key === "mouse") {
    return "Speed · path efficiency";
  }
  if (key === "linguistic") {
    return "Flow · word-finding";
  }
  return "Routine · session shape";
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function renderLiveMetric(label: string, value: string): string {
  return `
    <article class="live-metric">
      <p>${escapeHtml(label)}</p>
      <strong>${escapeHtml(value)}</strong>
    </article>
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

  return window.localStorage.getItem("cognitive-fingerprint-theme") === "dark" ? "dark" : "light";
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

let activeLiveStatsPoll: { intervalId: number; unsubscribe: () => void } | undefined;

function stopLiveStatsPanel(): void {
  if (activeLiveStatsPoll) {
    window.clearInterval(activeLiveStatsPoll.intervalId);
    activeLiveStatsPoll.unsubscribe();
    activeLiveStatsPoll = undefined;
  }
}

function bindLiveStatsPanel(listener: (stats: LiveStatsSnapshot) => void): void {
  const bridge = getLiveStatsBridge();
  if (!bridge) {
    return;
  }

  // Re-renders (and application reset) must not stack polls: the previous interval
  // would keep invoking a main-process handler that may already be unregistered.
  stopLiveStatsPanel();

  const fetchSnapshot = (): void => {
    void bridge
      .fetchCurrentLiveStats()
      .then(listener)
      .catch(() => listener(EMPTY_LIVE_STATS));
  };

  fetchSnapshot();
  activeLiveStatsPoll = {
    intervalId: window.setInterval(fetchSnapshot, 1_000),
    unsubscribe: bridge.onLiveStatsUpdate(listener),
  };
}

function getLiveStatsBridge(): LiveStatsBridge | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.cognitiveFingerprint?.liveStats;
}

/**
 * Confirms via the main-process dialog: window.confirm leaves renderer keyboard
 * input broken in Electron until the window is blurred and refocused. The native
 * fallback only serves preload-less dev harnesses.
 */
async function confirmWithUser(message: string): Promise<boolean> {
  const bridge = typeof window === "undefined" ? undefined : window.cognitiveFingerprint?.ui;
  if (bridge) {
    return bridge.confirm(message);
  }

  return window.confirm(message);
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

function formatShortDate(date: string): string {
  const [, month, day] = date.split("-");
  return month && day ? `${month}/${day}` : date;
}

function formatSessionClock(updatedAt: number | null): string {
  const date = updatedAt === null ? new Date() : new Date(updatedAt);
  if (Number.isNaN(date.getTime())) {
    return "--:--";
  }

  return date.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

function displayProfileName(displayName: string): string {
  return displayName.trim() || "there";
}

function displayInitial(displayName: string): string {
  return displayProfileName(displayName).trim().charAt(0).toUpperCase() || "T";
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

export function formatOperationError(prefix: string, error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (!message) {
    return prefix;
  }

  const endpointMatch = message.match(/https?:\/\/\S+/);
  if (message.includes("/v1/ingest/daily-features") && message.includes("fetch failed")) {
    const endpoint = endpointMatch?.[0].replace(/[.)\]]+$/, "") ?? "the configured API";
    const origin = endpoint.replace(/\/v1\/ingest\/daily-features.*$/, "");
    return `${prefix}: API not reachable at ${origin}. Start the API or update desktop/.env API_BASE_URL, then try again.`;
  }

  return `${prefix}: ${message}`;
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
