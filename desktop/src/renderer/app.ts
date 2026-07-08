import type {
  DailyFeatureReadback,
  DailyFeatureVector,
  DetectionTrajectoryPoint,
  SelfStatusReadback,
  Tier2AlertSendResult,
} from "../sync/dailyFeatureClient";
import { type ConsentBridge, mountConsentGate } from "./consent";
import logoUrl from "./assets/logo.png";

export const desktopRendererToolingStatus = "ready" as const;

type ViewMode = "dashboard" | "history" | "rules";
type ThemeMode = "light" | "dark";
type LanguageCode = "en" | "zh" | "ms" | "ta";

interface DailyFeatureBridge {
  uploadTodayDailyFeature?: () => Promise<unknown>;
  fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
  fetchDailyFeatureHistory?: () => Promise<{
    user_id: string;
    daily_features: DailyFeatureVector[];
  }>;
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

interface DetectionBridge {
  fetchSelfStatus: () => Promise<SelfStatusReadback>;
  fetchDetectionTrajectory: () => Promise<{
    user_id: string;
    detector: string;
    points: DetectionTrajectoryPoint[];
  }>;
  sendTier2Alert: () => Promise<Tier2AlertSendResult>;
}

// Real detector output surfaced on the dashboard: the person's current tier and
// sharing state, plus the day-by-day trajectory. Replaces the earlier
// browser-computed steadiness approximation with the API's persisted results.
interface DetectionView {
  selfStatus?: SelfStatusReadback;
  trajectory?: DetectionTrajectoryPoint[];
  alertFeedback?: string;
  sending?: boolean;
}

interface DashboardState {
  displayName: string;
  currentView: ViewMode;
  theme: ThemeMode;
  language: LanguageCode;
  latestVector?: DailyFeatureVector;
  historyVectors?: DailyFeatureVector[];
  liveStats: LiveStatsSnapshot;
  detection: DetectionView;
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
      detection?: DetectionBridge;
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

const NAV_ITEMS: readonly { view: ViewMode; labelKey: TranslationKey; groupKey: TranslationKey }[] =
  [
    { view: "dashboard", labelKey: "navDashboard", groupKey: "groupObserve" },
    { view: "history", labelKey: "navHistory", groupKey: "groupMeasure" },
    { view: "rules", labelKey: "navRules", groupKey: "groupInspect" },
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
    vectorLoaded: "Vector loaded",
    noVectorYet: "No vector yet",
    refreshSavedData: "Refresh saved data",
    dailyFeatureControls: "Daily feature controls",
    showing: "Showing {view}",
    loadingSavedData: "Loading saved data",
    savedDataLoaded: "Saved data loaded",
    noSavedSummary: "No saved summary yet",
    savedHistory: "Saved history",
    historyRawData: "History raw data",
    storedDailyVectors: "{count} stored daily vectors",
    loadingDatabaseValues: "Loading database values",
    noSavedHistoryLoaded: "No saved history loaded",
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
    groupObserve: "观察",
    groupMeasure: "测量",
    groupInspect: "检查",
    languageLabel: "语言",
    switchToLight: "切换到浅色模式",
    switchToDark: "切换到深色模式",
    trackingLocally: "正在本机追踪",
    currentSession: "当前会话",
    liveAggregateStats: "实时汇总统计",
    storedDailyVector: "已保存的每日向量",
    vectorLoaded: "向量已载入",
    noVectorYet: "还没有向量",
    refreshSavedData: "刷新已保存数据",
    dailyFeatureControls: "每日特征控制",
    showing: "正在显示{view}",
    loadingSavedData: "正在加载已保存数据",
    savedDataLoaded: "已保存数据已载入",
    noSavedSummary: "还没有已保存摘要",
    savedHistory: "已保存历史",
    historyRawData: "历史原始数据",
    storedDailyVectors: "{count} 条已保存每日向量",
    loadingDatabaseValues: "正在加载数据库数据",
    noSavedHistoryLoaded: "未载入已保存历史",
    savedHistoryLoaded: "已保存历史已载入",
    noSavedHistoryYet: "还没有已保存历史",
    noStoredVectorLoaded: "未载入已保存向量",
    trackingUnavailable: "追踪不可用",
    startingTracker: "正在启动追踪器",
    waitingForActivity: "等待活动",
    updatingLive: "正在实时更新",
    nativeInputWarning: "原生输入追踪未启动。请重建或重新安装 uiohook-napi，然后重启桌面应用。",
  },
  ms: {
    appName: "Cognitive Fingerprint",
    aggregateViewer: "Paparan agregat",
    ariaSections: "Bahagian papan pemuka",
    navDashboard: "Papan pemuka",
    navHistory: "Sejarah",
    navRules: "Peraturan pengesanan",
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
    vectorLoaded: "Vektor dimuatkan",
    noVectorYet: "Belum ada vektor",
    refreshSavedData: "Segar semula data tersimpan",
    dailyFeatureControls: "Kawalan ciri harian",
    showing: "Memaparkan {view}",
    loadingSavedData: "Memuatkan data tersimpan",
    savedDataLoaded: "Data tersimpan dimuatkan",
    noSavedSummary: "Belum ada ringkasan tersimpan",
    savedHistory: "Sejarah tersimpan",
    historyRawData: "Data mentah sejarah",
    storedDailyVectors: "{count} vektor harian tersimpan",
    loadingDatabaseValues: "Memuatkan nilai pangkalan data",
    noSavedHistoryLoaded: "Tiada sejarah tersimpan dimuatkan",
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
    vectorLoaded: "வெக்டர் ஏற்றப்பட்டது",
    noVectorYet: "இன்னும் வெக்டர் இல்லை",
    refreshSavedData: "சேமித்த தரவை புதுப்பி",
    dailyFeatureControls: "தினசரி அம்ச கட்டுப்பாடுகள்",
    showing: "{view} காட்டப்படுகிறது",
    loadingSavedData: "சேமித்த தரவு ஏற்றப்படுகிறது",
    savedDataLoaded: "சேமித்த தரவு ஏற்றப்பட்டது",
    noSavedSummary: "சேமித்த சுருக்கம் இன்னும் இல்லை",
    savedHistory: "சேமித்த வரலாறு",
    historyRawData: "வரலாற்று மூல தரவு",
    storedDailyVectors: "{count} சேமித்த தினசரி வெக்டர்கள்",
    loadingDatabaseValues: "தரவுத்தள மதிப்புகள் ஏற்றப்படுகின்றன",
    noSavedHistoryLoaded: "சேமித்த வரலாறு ஏற்றப்படவில்லை",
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

const DETECTION_CONFIG_REFERENCE = "api/config/detection.yaml";
const DETECTION_ALERT_REFERENCE = "api/app/notifications/alerting.py";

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
    { group: "usage", countsTowardTier2: false },
    { group: "linguistic", countsTowardTier2: true },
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

interface SteadinessPoint {
  readonly date: string;
  readonly score: number;
}

// Non-alarming plain-language names for the detector's feature groups, used for
// the drift chips on the overview (mirrors the API's caregiver-facing labels).
const GROUP_LABELS: Record<string, string> = {
  keystroke: "Typing rhythm",
  mouse: "Mouse steadiness",
  linguistic: "Writing clarity",
  usage: "Daily routine",
};

// Copy for each personal tier. Deliberately gentle and non-diagnostic: a tier is
// a prompt for a human conversation, not a clinical result.
const TIER_OVERVIEW_COPY: Record<
  DetectionTrajectoryPoint["tier"],
  { status: "usual" | "watch"; headline: string; subhead: string }
> = {
  tier_0: {
    status: "usual",
    headline: "Within your usual range",
    subhead: "Your patterns look steady compared with your own baseline.",
  },
  tier_1: {
    status: "watch",
    headline: "Worth a gentle look",
    subhead: "Some patterns have drifted from your usual range recently.",
  },
  tier_2: {
    status: "watch",
    headline: "A sustained change worth noticing",
    subhead:
      "Several patterns have stayed outside your usual range for a while. This is not a diagnosis — stress, sleep, illness, or medication can all cause it.",
  },
};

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

export function renderDetectionOverview(detection: DetectionView | undefined): string {
  const trajectory = detection?.trajectory ?? [];
  const points: SteadinessPoint[] = trajectory.map((point) => ({
    date: point.date,
    // The chart's y-axis is "distance from usual" (higher = more drift); benign
    // improvement (negative composite z) reads as steady, so clamp at zero.
    score: Math.max(0, Number(point.composite_z.toFixed(3))),
  }));
  const latest = trajectory.at(-1);
  const tier = detection?.selfStatus?.tier ?? latest?.tier;

  if (!tier || points.length === 0) {
    return `
      <section class="panel steadiness-panel" aria-labelledby="steadiness-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow">Steadiness overview</p>
            <h2 id="steadiness-title">Overall steadiness</h2>
          </div>
        </div>
        ${renderEmptyState("Your steadiness overview will appear once a few days of activity have been recorded.")}
      </section>
    `;
  }

  const copy = TIER_OVERVIEW_COPY[tier];
  const drifting = latest?.drifting_feature_groups ?? [];

  return `
    <section class="panel steadiness-panel" aria-labelledby="steadiness-title">
      <div class="steadiness-header">
        <div>
          <p class="eyebrow">Steadiness overview</p>
          <h2 id="steadiness-title">Overall steadiness</h2>
          <strong class="steadiness-headline steadiness-headline-${copy.status}">${escapeHtml(copy.headline)}</strong>
          <p class="steadiness-subhead">${escapeHtml(copy.subhead)}</p>
        </div>
        <div class="steadiness-meta">
          <span>Last updated</span>
          <strong>${escapeHtml(latest?.date ?? "n/a")}</strong>
          <span>${points.length} recorded days</span>
        </div>
      </div>
      ${renderSteadinessChart(points, "Overall steadiness over recorded history")}
      ${drifting.length > 0 ? renderDriftingChips(drifting) : ""}
      ${renderCaregiverAction(detection)}
    </section>
  `;
}

function renderDriftingChips(groups: readonly string[]): string {
  return `
    <div class="drift-chip-row" aria-label="Signals outside your usual range">
      ${groups
        .map(
          (group) => `<span class="drift-chip">${escapeHtml(GROUP_LABELS[group] ?? group)}</span>`,
        )
        .join("")}
    </div>
  `;
}

// The Tier 2 caregiver email is only ever sent when the person chooses to send
// it here — detection never notifies a caregiver on its own.
function renderCaregiverAction(detection: DetectionView | undefined): string {
  const selfStatus = detection?.selfStatus;
  if (!selfStatus) {
    return "";
  }

  if (selfStatus.caregiver_disclosure.shared) {
    const name = selfStatus.caregiver_disclosure.display_name;
    return `
      <p class="caregiver-shared-note">Your caregiver${
        name ? ` ${escapeHtml(name)}` : ""
      } has been notified about this change.</p>
    `;
  }

  if (!selfStatus.alert_available) {
    return detection?.alertFeedback
      ? `<p class="caregiver-action-feedback">${escapeHtml(detection.alertFeedback)}</p>`
      : "";
  }

  return `
    <div class="caregiver-action">
      <p>You can choose to let your caregiver know about this change. Nothing is shared unless you send it.</p>
      <button class="primary-action" type="button" data-notify-caregiver ${
        detection?.sending ? "disabled" : ""
      }>${detection?.sending ? "Sending…" : "Notify my caregiver"}</button>
      ${
        detection?.alertFeedback
          ? `<p class="caregiver-action-feedback">${escapeHtml(detection.alertFeedback)}</p>`
          : ""
      }
    </div>
  `;
}

export function renderUserDashboardMarkup(
  vector: DailyFeatureVector | undefined,
  stats: LiveStatsSnapshot,
  language: LanguageCode = "en",
  detection?: DetectionView,
): string {
  return `
    <section class="dashboard-stack dashboard-stack-compact" aria-labelledby="dashboard-title">
      <section class="panel live-stats" aria-labelledby="live-stats-title" data-live-stats-panel>
        ${renderLiveStatsMarkup(stats, language)}
      </section>

      <div data-detection-overview>
        ${renderDetectionOverview(detection)}
      </div>

      <div class="dashboard-content" data-dashboard-content>
        ${
          vector
            ? renderDailyFeatureMarkup(vector, language)
            : renderEmptyState(t(language, "noStoredVectorLoaded"))
        }
      </div>
    </section>
  `;
}

export function renderAppShellForTest(overrides: Partial<DashboardState> = {}): string {
  return renderShell({
    displayName: "there",
    currentView: "dashboard",
    theme: "dark",
    language: "en",
    liveStats: EMPTY_LIVE_STATS,
    detection: {},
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
    liveStats: EMPTY_LIVE_STATS,
    detection: {},
    operationStatus: t(getStoredLanguage(), "loadingSavedData"),
    historyVectors: getDailyFeatureBridge() ? undefined : [...HISTORY_VECTORS],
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
  void loadHistoryVectors(state, render);
  void loadDetection(state, render);
}

function renderShell(state: DashboardState): string {
  return `
    <main class="app-frame">
      <aside class="app-sidebar" aria-label="${t(state.language, "ariaSections")}">
        <div class="sidebar-brand">
          <img class="brand-mark brand-mark-sidebar" src="${logoUrl}" alt="" />
          <div class="sidebar-brand-copy">
            <p class="eyebrow">${t(state.language, "appName")}</p>
            <strong>${t(state.language, "aggregateViewer")}</strong>
          </div>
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
                    <option value="${option.code}" ${
                      option.code === state.language ? "selected" : ""
                    }>${option.label}</option>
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
      <button class="secondary-action" type="button" data-refresh-latest>${t(
        state.language,
        "refreshSavedData",
      )}</button>
      <p class="operation-status" data-operation-status>${escapeHtml(state.operationStatus)}</p>
    </section>
  `;
}

function renderSidebarNav(activeView: ViewMode, language: LanguageCode): string {
  let lastGroup = "";
  return `
    <nav class="sidebar-nav">
      ${NAV_ITEMS.map((item) => {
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
      }).join("")}
    </nav>
  `;
}

function renderActiveView(state: DashboardState): string {
  if (state.currentView === "history") {
    return `
      <section class="panel history-panel" aria-labelledby="history-raw-title">
        <div class="section-heading">
          <div>
            <p class="eyebrow">${t(state.language, "savedHistory")}</p>
            <h2 id="history-raw-title">${t(state.language, "historyRawData")}</h2>
          </div>
          <p class="panel-note">${
            state.historyVectors
              ? t(state.language, "storedDailyVectors", {
                  count: state.historyVectors.length.toString(),
                })
              : t(state.language, "loadingDatabaseValues")
          }</p>
        </div>
        ${
          state.historyVectors && state.historyVectors.length > 0
            ? renderHistoryRawData(state.historyVectors)
            : renderEmptyState(t(state.language, "noSavedHistoryLoaded"))
        }
      </section>
    `;
  }

  if (state.currentView === "rules") {
    return renderDetectionRulesView();
  }

  return renderUserDashboardMarkup(
    state.latestVector,
    state.liveStats,
    state.language,
    state.detection,
  );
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
        if (view === "history") {
          void loadHistoryVectors(state, render);
        }
      }
    });
  }

  const refreshButton = root.querySelector<HTMLButtonElement>("[data-refresh-latest]");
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

  refreshButton?.addEventListener("click", () => {
    void (async () => {
      await loadLatestVector(state, render);
      await loadDetection(state, render);
      if (state.currentView === "history") {
        await loadHistoryVectors(state, render);
      }
    })();
  });

  const notifyButton = root.querySelector<HTMLButtonElement>("[data-notify-caregiver]");
  notifyButton?.addEventListener("click", () => {
    void notifyCaregiver(state, render);
  });
}

function updateDynamicPanels(root: HTMLElement, state: DashboardState): void {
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
    if (state.currentView === "history") {
      state.operationStatus = t(state.language, "savedHistoryLoaded");
      render();
    }
  } catch {
    state.historyVectors = [];
    if (state.currentView === "history") {
      state.operationStatus = t(state.language, "noSavedHistoryYet");
      render();
    }
  }
}

async function loadDetection(state: DashboardState, render: () => void): Promise<void> {
  const bridge = getDetectionBridge();
  if (!bridge) {
    return;
  }

  // Self-status and the trajectory are independent reads; a failure of one (for
  // example, no history yet → 404) must not suppress the other. Missing data
  // falls through to the overview's empty state rather than an error.
  const [selfStatus, trajectory] = await Promise.all([
    bridge.fetchSelfStatus().catch(() => undefined),
    bridge
      .fetchDetectionTrajectory()
      .then((readback) => readback.points)
      .catch(() => undefined),
  ]);

  state.detection = {
    ...state.detection,
    selfStatus,
    trajectory,
  };
  render();
}

async function notifyCaregiver(state: DashboardState, render: () => void): Promise<void> {
  const bridge = getDetectionBridge();
  if (!bridge || state.detection.sending) {
    return;
  }

  state.detection = { ...state.detection, sending: true, alertFeedback: undefined };
  render();

  try {
    const result = await bridge.sendTier2Alert();
    state.detection = { ...state.detection, sending: false, alertFeedback: result.detail };
  } catch {
    state.detection = {
      ...state.detection,
      sending: false,
      alertFeedback: "The notification could not be sent. Please try again later.",
    };
  }

  render();
  // Refresh disclosure/availability so a successful send flips the overview from
  // the action button to the "caregiver notified" note.
  await loadDetection(state, render);
}

function getDetectionBridge(): DetectionBridge | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.cognitiveFingerprint?.detection;
}

function renderSteadinessChart(points: readonly SteadinessPoint[], label: string): string {
  if (points.length < 2) {
    return renderEmptyState("At least two saved days are needed for the trend chart.");
  }

  const width = 760;
  const height = 220;
  const paddingLeft = 54;
  const paddingRight = 26;
  const paddingTop = 22;
  const paddingBottom = 38;
  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;
  const maxScore = Math.max(3, ...points.map((point) => point.score));
  const xForIndex = (index: number): number =>
    paddingLeft + (chartWidth * index) / Math.max(1, points.length - 1);
  const yForScore = (score: number): number =>
    paddingTop + chartHeight * (1 - Math.min(score, maxScore) / maxScore);
  const usualY = yForScore(DETECTION_RULES.recovery.recoveryBand);
  const linePoints = points
    .map((point, index) => `${xForIndex(index)},${yForScore(point.score)}`)
    .join(" ");

  return `
    <figure class="steadiness-chart">
      <figcaption>
        <strong>Last ${points.length} saved days</strong>
        <span><i></i>Composite steadiness <b></b>Usual range</span>
      </figcaption>
      <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(label)}">
        <line class="steadiness-axis" x1="${paddingLeft}" y1="${paddingTop}" x2="${paddingLeft}" y2="${height - paddingBottom}"></line>
        <line class="steadiness-axis" x1="${paddingLeft}" y1="${height - paddingBottom}" x2="${width - paddingRight}" y2="${height - paddingBottom}"></line>
        <rect class="steadiness-usual-band" x="${paddingLeft}" y="${usualY}" width="${chartWidth}" height="${height - paddingBottom - usualY}"></rect>
        <line class="steadiness-usual-line" x1="${paddingLeft}" y1="${usualY}" x2="${width - paddingRight}" y2="${usualY}"></line>
        <text class="steadiness-axis-label" x="8" y="${paddingTop + 4}">High</text>
        <text class="steadiness-axis-label" x="8" y="${usualY + 4}">Usual</text>
        <text class="steadiness-axis-label" x="8" y="${height - paddingBottom + 4}">Low</text>
        <polyline class="steadiness-line" points="${linePoints}"></polyline>
        ${points
          .map(
            (point, index) => `
              <circle class="steadiness-dot" cx="${xForIndex(index)}" cy="${yForScore(point.score)}" r="3">
                <title>${escapeHtml(`${point.date}: ${formatRawNumber(point.score)}`)}</title>
              </circle>
            `,
          )
          .join("")}
        <text class="steadiness-date-label" x="${paddingLeft}" y="${height - 10}">${escapeHtml(formatShortDate(points[0].date))}</text>
        <text class="steadiness-date-label" x="${width - paddingRight}" y="${height - 10}" text-anchor="end">${escapeHtml(formatShortDate(points.at(-1)?.date ?? ""))}</text>
      </svg>
    </figure>
  `;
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

function getProfileDisplayName(): string {
  if (typeof window === "undefined") {
    return "";
  }

  return window.cognitiveFingerprint?.profile?.displayName ?? "";
}

function getStoredTheme(): ThemeMode {
  if (typeof window === "undefined") {
    return "dark";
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
  return view === "dashboard" || view === "history" || view === "rules";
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

function formatShortDate(date: string): string {
  const [, month, day] = date.split("-");
  return month && day ? `${month}/${day}` : date;
}

function getLiveStatsStatusText(stats: LiveStatsSnapshot, language: LanguageCode): string {
  if (stats.captureStatus === "failed") {
    return t(language, "trackingUnavailable");
  }

  if (stats.captureStatus === "starting") {
    return t(language, "startingTracker");
  }

  return stats.updatedAt === null ? t(language, "waitingForActivity") : t(language, "updatingLive");
}

function renderEmptyState(message: string): string {
  return `<section class="empty-state"><p>${escapeHtml(message)}</p></section>`;
}

function t(
  language: LanguageCode,
  key: TranslationKey,
  replacements: Partial<Record<"count" | "name" | "view", string>> = {},
): string {
  let text: string = TRANSLATIONS[language][key] ?? TRANSLATIONS.en[key];
  for (const [placeholder, value] of Object.entries(replacements)) {
    text = text.replaceAll(`{${placeholder}}`, value);
  }
  return text;
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
