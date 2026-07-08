import { useMemo, useRef, useState } from "react";
import {
  NativeTouchEvent,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
} from "react-native";

import {
  BASELINE_USABLE_DAYS,
  DEMO_USABLE_DAYS,
  MEASUREMENT_RULES,
  SIGNAL_CARDS,
  STEADINESS_POINTS,
} from "./src/data/demoDashboard";
import {
  buildMobileDailyFeatureVector,
  createFingerSessionTracker,
  type FingerInputSample,
  type FingerStatsSnapshot,
} from "./src/features/fingerSession";
import type { MobileFeatureVector, MobileSignalCard, MobileSteadinessPoint } from "./src/types";

type ConsentStatus = "pending" | "granted" | "declined";
type ViewMode = "overview" | "live" | "measured" | "settings";
type AgeRange = "under_50" | "50_59" | "60_69" | "70_79" | "80_plus" | "prefer_not";

const AGE_OPTIONS: readonly { value: AgeRange; label: string }[] = [
  { value: "under_50", label: "Under 50" },
  { value: "50_59", label: "50-59" },
  { value: "60_69", label: "60-69" },
  { value: "70_79", label: "70-79" },
  { value: "80_plus", label: "80+" },
  { value: "prefer_not", label: "Prefer not" },
];

const NAV_ITEMS: readonly { key: ViewMode; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "live", label: "Live" },
  { key: "measured", label: "Measured" },
  { key: "settings", label: "Settings" },
];

const EMPTY_STATS = createFingerSessionTracker().snapshot();

export default function App() {
  const trackerRef = useRef(createFingerSessionTracker());
  const [consentStatus, setConsentStatus] = useState<ConsentStatus>("pending");
  const [displayName, setDisplayName] = useState("");
  const [ageRange, setAgeRange] = useState<AgeRange | null>(null);
  const [setupError, setSetupError] = useState("");
  const [currentView, setCurrentView] = useState<ViewMode>("overview");
  const [liveStats, setLiveStats] = useState<FingerStatsSnapshot>(EMPTY_STATS);
  const [caregiverSharing, setCaregiverSharing] = useState(false);

  const localVector = useMemo(
    () =>
      buildMobileDailyFeatureVector(liveStats, {
        userId: "usr_mobile_demo_001",
        deviceId: "dev_mobile_demo_001",
      }),
    [liveStats],
  );

  const onGrant = () => {
    if (displayName.trim().length === 0 || ageRange === null) {
      setSetupError("Please add your name and age range first.");
      return;
    }
    setSetupError("");
    setConsentStatus("granted");
  };

  const onReset = () => {
    setLiveStats(trackerRef.current.reset());
  };

  if (consentStatus !== "granted") {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" />
        <ScrollView contentContainerStyle={styles.consentContainer}>
          {consentStatus === "declined" ? (
            <DeclinedScreen onResume={() => setConsentStatus("pending")} />
          ) : (
            <ConsentScreen
              ageRange={ageRange}
              displayName={displayName}
              error={setupError}
              onAgeRangeChange={setAgeRange}
              onDecline={() => setConsentStatus("declined")}
              onDisplayNameChange={setDisplayName}
              onGrant={onGrant}
            />
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <View
        style={styles.appFrame}
        onTouchEnd={(event) => captureTouch("end", event, trackerRef.current, setLiveStats)}
        onTouchMove={(event) => captureTouch("move", event, trackerRef.current, setLiveStats)}
        onTouchStart={(event) => captureTouch("start", event, trackerRef.current, setLiveStats)}
      >
        <View style={styles.topbar}>
          <View style={styles.brandRow}>
            <View style={styles.brandMark}>
              <Text style={styles.brandMarkText}>CF</Text>
            </View>
            <View>
              <Text style={styles.kicker}>Cognitive Fingerprint</Text>
              <Text style={styles.topbarTitle}>Hi {displayName.trim() || "there"}</Text>
            </View>
          </View>
          <View style={styles.localBadge}>
            <Text style={styles.localBadgeText}>Local</Text>
          </View>
        </View>

        <View style={styles.navRow}>
          {NAV_ITEMS.map((item) => (
            <Pressable
              accessibilityRole="button"
              key={item.key}
              onPress={() => setCurrentView(item.key)}
              style={[styles.navItem, currentView === item.key && styles.navItemActive]}
            >
              <Text style={[styles.navText, currentView === item.key && styles.navTextActive]}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <ScrollView contentContainerStyle={styles.screenScroll}>
          {currentView === "overview" ? (
            <OverviewScreen liveStats={liveStats} />
          ) : currentView === "live" ? (
            <LiveScreen liveStats={liveStats} onReset={onReset} />
          ) : currentView === "measured" ? (
            <MeasuredScreen localVector={localVector} />
          ) : (
            <SettingsScreen
              caregiverSharing={caregiverSharing}
              displayName={displayName}
              localVector={localVector}
              onCaregiverSharingChange={setCaregiverSharing}
              onReset={onReset}
            />
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function ConsentScreen(props: {
  ageRange: AgeRange | null;
  displayName: string;
  error: string;
  onAgeRangeChange: (ageRange: AgeRange) => void;
  onDecline: () => void;
  onDisplayNameChange: (name: string) => void;
  onGrant: () => void;
}) {
  return (
    <View style={styles.consentStack}>
      <View style={styles.brandMarkLarge}>
        <Text style={styles.brandMarkLargeText}>CF</Text>
      </View>
      <Text style={styles.kicker}>Welcome</Text>
      <Text style={styles.consentTitle}>Before we begin, here's exactly how this works.</Text>
      <Text style={styles.consentLead}>
        This phone clone learns aggregate finger rhythm inside the app. It starts only when you
        choose to turn it on.
      </Text>

      <View style={styles.setupPanel}>
        <Text style={styles.panelTitle}>Set up this phone</Text>
        <Text style={styles.helpText}>Used only to personalize this local dashboard.</Text>
        <TextInput
          accessibilityLabel="Display name"
          autoCapitalize="words"
          maxLength={80}
          onChangeText={props.onDisplayNameChange}
          placeholder="Margaret"
          placeholderTextColor={COLORS.muted}
          style={styles.textInput}
          value={props.displayName}
        />
        <View style={styles.ageGrid}>
          {AGE_OPTIONS.map((option) => (
            <Pressable
              accessibilityRole="button"
              key={option.value}
              onPress={() => props.onAgeRangeChange(option.value)}
              style={[styles.ageChip, props.ageRange === option.value && styles.ageChipActive]}
            >
              <Text
                style={[
                  styles.ageChipText,
                  props.ageRange === option.value && styles.ageChipTextActive,
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.consentCardGrid}>
        <ConsentCard title="What we notice" body="Finger rhythm and touch steadiness inside this app." />
        <ConsentCard title="What stays private" body="Typed words and raw touch paths are not stored or sent." />
        <ConsentCard title="Who can see it" body="You, and only someone you choose after opt-in sharing." />
      </View>

      {props.error ? <Text style={styles.errorText}>{props.error}</Text> : null}

      <View style={styles.actionRow}>
        <Pressable accessibilityRole="button" onPress={props.onGrant} style={styles.primaryAction}>
          <Text style={styles.primaryActionText}>Start learning my finger rhythm</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={props.onDecline} style={styles.secondaryAction}>
          <Text style={styles.secondaryActionText}>Not now</Text>
        </Pressable>
      </View>
      <Text style={styles.footnote}>
        Nothing is tracked until you start. This is an early signal, not a diagnosis.
      </Text>
    </View>
  );
}

function DeclinedScreen({ onResume }: { onResume: () => void }) {
  return (
    <View style={styles.consentStack}>
      <View style={styles.brandMarkLarge}>
        <Text style={styles.brandMarkLargeText}>CF</Text>
      </View>
      <Text style={styles.kicker}>Nothing is being monitored</Text>
      <Text style={styles.consentTitle}>You're in control.</Text>
      <Text style={styles.consentLead}>
        Quiet monitoring is off. No touch summaries are being captured or uploaded.
      </Text>
      <Pressable accessibilityRole="button" onPress={onResume} style={styles.primaryAction}>
        <Text style={styles.primaryActionText}>Turn on quiet monitoring</Text>
      </Pressable>
    </View>
  );
}

function ConsentCard({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.consentCard}>
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardBody}>{body}</Text>
    </View>
  );
}

function OverviewScreen({ liveStats }: { liveStats: FingerStatsSnapshot }) {
  const progress = Math.round((DEMO_USABLE_DAYS / BASELINE_USABLE_DAYS) * 100);
  return (
    <View style={styles.stack}>
      <View style={styles.statusPanel}>
        <Text style={styles.kicker}>Getting to know you</Text>
        <Text style={styles.statusTitle}>
          Learning your phone rhythm, day {DEMO_USABLE_DAYS} of {BASELINE_USABLE_DAYS}
        </Text>
        <Text style={styles.statusBody}>
          Trends appear once there are enough usable days. Short or quiet days stay as incomplete
          context.
        </Text>
        <View
          accessibilityLabel={`Baseline learning progress ${progress} percent`}
          accessibilityRole="progressbar"
          style={styles.progressTrack}
        >
          <View style={[styles.progressFill, { width: `${progress}%` }]} />
        </View>
      </View>

      <View style={styles.panel}>
        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>Overall steadiness</Text>
          <Text style={styles.sectionHint}>Distance from usual</Text>
        </View>
        <SteadinessBars points={STEADINESS_POINTS} />
      </View>

      <View style={styles.signalGrid}>
        {SIGNAL_CARDS.map((card) => (
          <SignalCard card={card} key={card.key} />
        ))}
      </View>

      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Current local session</Text>
        <View style={styles.metricGrid}>
          <Metric label="Finger touches" value={formatInteger(liveStats.touchCount)} />
          <Metric
            label="Finger rhythm"
            value={formatNullable(liveStats.fingerCadenceMedianMs, "ms")}
          />
          <Metric label="Touch speed" value={formatNullable(liveStats.touchSpeedMean, "px/s")} />
        </View>
      </View>
    </View>
  );
}

function LiveScreen({
  liveStats,
  onReset,
}: {
  liveStats: FingerStatsSnapshot;
  onReset: () => void;
}) {
  return (
    <View style={styles.stack}>
      <View style={styles.livePanel}>
        <View style={styles.sectionHeading}>
          <View>
            <Text style={styles.liveKicker}>Today</Text>
            <Text style={styles.liveTitle}>Finger activity</Text>
          </View>
          <Text style={styles.liveClock}>{formatClock(liveStats.updatedAt)}</Text>
        </View>
        <View style={styles.liveMetricGrid}>
          <Metric dark label="Touches" value={formatInteger(liveStats.touchCount)} />
          <Metric dark label="Rhythm" value={formatNullable(liveStats.fingerCadenceMedianMs, "ms")} />
          <Metric dark label="Press time" value={formatNullable(liveStats.pressDurationMedianMs, "ms")} />
          <Metric dark label="Pauses" value={formatInteger(liveStats.touchPauseCount)} />
        </View>
        <Text style={styles.livePrivacy}>
          Only aggregate counts and medians are shown here. Raw touch coordinates are discarded
          immediately after each update.
        </Text>
      </View>

      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Session shape</Text>
        <View style={styles.metricGrid}>
          <Metric label="Tap rate" value={`${formatNumber(liveStats.tapRatePerMin)} /min`} />
          <Metric label="Path efficiency" value={formatNullable(liveStats.pathEfficiency, "")} />
          <Metric label="Active time" value={`${formatNumber(liveStats.activeSeconds)} sec`} />
        </View>
        <Pressable accessibilityRole="button" onPress={onReset} style={styles.secondaryActionFull}>
          <Text style={styles.secondaryActionText}>Reset local sample</Text>
        </Pressable>
      </View>
    </View>
  );
}

function MeasuredScreen({ localVector }: { localVector: MobileFeatureVector }) {
  return (
    <View style={styles.stack}>
      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>How it's measured</Text>
        <Text style={styles.statusBody}>
          The phone clone computes local numeric summaries. It does not send a mobile vector to the
          API while the server schema is desktop-only.
        </Text>
      </View>

      <View style={styles.measureGrid}>
        {MEASUREMENT_RULES.map((rule) => (
          <View style={styles.measureCard} key={rule.title}>
            <Text style={styles.cardTitle}>{rule.title}</Text>
            <Text style={styles.cardBody}>{rule.body}</Text>
            <Text style={styles.cardNote}>{rule.note}</Text>
          </View>
        ))}
      </View>

      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Local aggregate shape</Text>
        <Text style={styles.codeBlock}>{JSON.stringify(localVector.feature_groups, null, 2)}</Text>
      </View>
    </View>
  );
}

function SettingsScreen({
  caregiverSharing,
  displayName,
  localVector,
  onCaregiverSharingChange,
  onReset,
}: {
  caregiverSharing: boolean;
  displayName: string;
  localVector: MobileFeatureVector;
  onCaregiverSharingChange: (enabled: boolean) => void;
  onReset: () => void;
}) {
  return (
    <View style={styles.stack}>
      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Sharing</Text>
        <View style={styles.settingRow}>
          <View style={styles.settingCopy}>
            <Text style={styles.cardTitle}>
              {caregiverSharing ? "Caregiver sharing is on" : "Caregiver sharing is off"}
            </Text>
            <Text style={styles.cardBody}>
              {displayName.trim() || "The monitored person"} controls whether a trusted person can
              view the dashboard.
            </Text>
          </View>
          <Switch
            onValueChange={onCaregiverSharingChange}
            thumbColor={caregiverSharing ? COLORS.accent : COLORS.surface}
            trackColor={{ false: COLORS.borderStrong, true: COLORS.accentSoft }}
            value={caregiverSharing}
          />
        </View>
      </View>

      <View style={styles.panel}>
        <Text style={styles.sectionTitle}>Privacy boundary</Text>
        <Text style={styles.statusBody}>
          This clone keeps mobile summaries local. Future upload work must update the API schema
          before any phone feature vector leaves the device.
        </Text>
        <View style={styles.factRow}>
          <Metric label="Source" value={localVector.quality.source} />
          <Metric label="Groups" value={Object.keys(localVector.feature_groups).join(", ")} />
        </View>
      </View>

      <Pressable accessibilityRole="button" onPress={onReset} style={styles.dangerAction}>
        <Text style={styles.dangerActionText}>Clear local touch sample</Text>
      </Pressable>
    </View>
  );
}

function SignalCard({ card }: { card: MobileSignalCard }) {
  return (
    <View style={[styles.signalCard, card.tone === "watch" && styles.signalCardWatch]}>
      <View>
        <Text style={styles.cardTitle}>{card.label}</Text>
        <Text style={[styles.signalState, card.tone === "watch" && styles.signalStateWatch]}>
          {card.state}
        </Text>
      </View>
      <Sparkline values={card.values} tone={card.tone} />
      <Text style={styles.cardBody}>{card.detail}</Text>
    </View>
  );
}

function SteadinessBars({ points }: { points: readonly MobileSteadinessPoint[] }) {
  const max = Math.max(1, ...points.map((point) => point.value));
  return (
    <View style={styles.steadinessChart}>
      {points.map((point) => (
        <View style={styles.steadinessColumn} key={point.label}>
          <View style={styles.steadinessTrack}>
            <View
              style={[
                styles.steadinessBar,
                point.tier > 0 && styles.steadinessBarWatch,
                { height: `${Math.max(16, (point.value / max) * 100)}%` },
              ]}
            />
          </View>
          <Text style={styles.chartLabel}>{point.label}</Text>
        </View>
      ))}
    </View>
  );
}

function Sparkline({ values, tone }: { values: readonly number[]; tone: "steady" | "watch" | "muted" }) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = Math.max(1, max - min);
  return (
    <View style={styles.sparkline}>
      {values.map((value, index) => (
        <View
          key={`${value}-${index}`}
          style={[
            styles.sparkDot,
            tone === "watch" && styles.sparkDotWatch,
            tone === "muted" && styles.sparkDotMuted,
            { marginTop: 34 - ((value - min) / range) * 28 },
          ]}
        />
      ))}
    </View>
  );
}

function Metric({ dark = false, label, value }: { dark?: boolean; label: string; value: string }) {
  return (
    <View style={[styles.metricCard, dark && styles.metricCardDark]}>
      <Text style={[styles.metricLabel, dark && styles.metricLabelDark]}>{label}</Text>
      <Text style={[styles.metricValue, dark && styles.metricValueDark]}>{value}</Text>
    </View>
  );
}

function captureTouch(
  type: FingerInputSample["type"],
  event: GestureResponderEvent,
  tracker: ReturnType<typeof createFingerSessionTracker>,
  setLiveStats: (snapshot: FingerStatsSnapshot) => void,
): void {
  const touch = getPrimaryTouch(event.nativeEvent);
  const timestamp = normalizeTimestamp(touch.timestamp);
  setLiveStats(
    tracker.ingest({
      type,
      timestampMs: timestamp,
      x: touch.locationX,
      y: touch.locationY,
    }),
  );
}

function getPrimaryTouch(event: NativeTouchEvent): NativeTouchEvent {
  return event.changedTouches?.[0] ?? event;
}

function normalizeTimestamp(timestamp: number | undefined): number {
  return typeof timestamp === "number" && Number.isFinite(timestamp) ? timestamp : Date.now();
}

function formatNullable(value: number | null, unit: string): string {
  if (value === null) {
    return "n/a";
  }
  return unit ? `${formatNumber(value)} ${unit}` : formatNumber(value);
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? value.toString() : value.toFixed(2).replace(/\.?0+$/, "");
}

function formatInteger(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function formatClock(timestamp: number | null): string {
  const date = timestamp === null ? new Date() : new Date(timestamp);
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

const COLORS = {
  accent: "#2f7c68",
  accentDark: "#24473b",
  accentSoft: "#cfe8dd",
  appBg: "#f3f6f4",
  border: "#d9e1dc",
  borderStrong: "#c8d3cd",
  danger: "#9f3d36",
  heading: "#111827",
  muted: "#52635b",
  surface: "#ffffff",
  surfaceMuted: "#fbfcfd",
  surfaceSubtle: "#edf4ef",
  text: "#1f2933",
  warning: "#a15c11",
};

const styles = StyleSheet.create({
  actionRow: {
    gap: 10,
  },
  ageChip: {
    alignItems: "center",
    borderColor: COLORS.borderStrong,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 42,
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  ageChipActive: {
    backgroundColor: COLORS.accent,
    borderColor: COLORS.accent,
  },
  ageChipText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: "700",
  },
  ageChipTextActive: {
    color: COLORS.surface,
  },
  ageGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  appFrame: {
    backgroundColor: COLORS.appBg,
    flex: 1,
  },
  brandMark: {
    alignItems: "center",
    backgroundColor: COLORS.accent,
    borderRadius: 8,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  brandMarkLarge: {
    alignItems: "center",
    backgroundColor: COLORS.accent,
    borderRadius: 10,
    height: 56,
    justifyContent: "center",
    width: 56,
  },
  brandMarkLargeText: {
    color: COLORS.surface,
    fontSize: 18,
    fontWeight: "800",
  },
  brandMarkText: {
    color: COLORS.surface,
    fontSize: 14,
    fontWeight: "800",
  },
  brandRow: {
    alignItems: "center",
    flexDirection: "row",
    flex: 1,
    gap: 12,
    minWidth: 0,
  },
  cardBody: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  cardNote: {
    borderTopColor: COLORS.border,
    borderTopWidth: 1,
    color: COLORS.accentDark,
    fontSize: 12,
    fontWeight: "700",
    paddingTop: 10,
  },
  cardTitle: {
    color: COLORS.heading,
    fontSize: 15,
    fontWeight: "800",
    lineHeight: 20,
  },
  chartLabel: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center",
  },
  codeBlock: {
    backgroundColor: "#13213f",
    borderRadius: 8,
    color: "#e5efff",
    fontFamily: "monospace",
    fontSize: 11,
    lineHeight: 16,
    padding: 12,
  },
  consentCard: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.border,
    borderRadius: 8,
    borderWidth: 1,
    gap: 6,
    padding: 14,
  },
  consentCardGrid: {
    gap: 10,
  },
  consentContainer: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 20,
  },
  consentLead: {
    color: COLORS.text,
    fontSize: 16,
    lineHeight: 23,
  },
  consentStack: {
    alignSelf: "center",
    gap: 18,
    maxWidth: 520,
    width: "100%",
  },
  consentTitle: {
    color: COLORS.heading,
    fontSize: 28,
    fontWeight: "800",
    letterSpacing: 0,
    lineHeight: 34,
  },
  dangerAction: {
    alignItems: "center",
    backgroundColor: "#fff7f5",
    borderColor: "#dfb3ae",
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  dangerActionText: {
    color: COLORS.danger,
    fontSize: 15,
    fontWeight: "800",
  },
  errorText: {
    color: COLORS.danger,
    fontSize: 14,
    fontWeight: "700",
  },
  factRow: {
    gap: 10,
    marginTop: 14,
  },
  footnote: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  helpText: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  kicker: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0,
    textTransform: "uppercase",
  },
  liveClock: {
    color: "#b8c9ee",
    fontSize: 12,
    fontWeight: "800",
  },
  liveKicker: {
    color: "#b8c9ee",
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
  },
  liveMetricGrid: {
    gap: 10,
  },
  livePanel: {
    backgroundColor: "#13213f",
    borderColor: "#27385d",
    borderRadius: 8,
    borderWidth: 1,
    gap: 16,
    padding: 18,
  },
  livePrivacy: {
    borderTopColor: "#2d416a",
    borderTopWidth: 1,
    color: "#9fdbc1",
    fontSize: 12,
    lineHeight: 18,
    paddingTop: 12,
  },
  liveTitle: {
    color: COLORS.surface,
    fontSize: 24,
    fontWeight: "800",
    lineHeight: 30,
  },
  localBadge: {
    backgroundColor: COLORS.surfaceSubtle,
    borderColor: COLORS.border,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  localBadgeText: {
    color: COLORS.accentDark,
    fontSize: 12,
    fontWeight: "800",
  },
  measureCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: 8,
    borderWidth: 1,
    gap: 9,
    padding: 14,
  },
  measureGrid: {
    gap: 10,
  },
  metricCard: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.border,
    borderRadius: 8,
    borderWidth: 1,
    flex: 1,
    gap: 6,
    minHeight: 74,
    minWidth: 0,
    padding: 14,
  },
  metricCardDark: {
    backgroundColor: "#182b50",
    borderColor: "#263a61",
  },
  metricGrid: {
    gap: 10,
    marginTop: 14,
  },
  metricLabel: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "700",
  },
  metricLabelDark: {
    color: "#b8c9ee",
  },
  metricValue: {
    color: COLORS.heading,
    fontSize: 19,
    fontWeight: "800",
  },
  metricValueDark: {
    color: COLORS.surface,
  },
  navItem: {
    alignItems: "center",
    borderRadius: 8,
    flex: 1,
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  navItemActive: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderWidth: 1,
  },
  navRow: {
    backgroundColor: COLORS.surfaceSubtle,
    flexDirection: "row",
    gap: 6,
    padding: 10,
  },
  navText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "800",
  },
  navTextActive: {
    color: COLORS.heading,
  },
  panel: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: 8,
    borderWidth: 1,
    gap: 10,
    padding: 16,
  },
  panelTitle: {
    color: COLORS.heading,
    fontSize: 16,
    fontWeight: "800",
  },
  primaryAction: {
    alignItems: "center",
    backgroundColor: COLORS.accent,
    borderRadius: 8,
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  primaryActionText: {
    color: COLORS.surface,
    fontSize: 15,
    fontWeight: "800",
  },
  progressFill: {
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    height: "100%",
  },
  progressTrack: {
    backgroundColor: COLORS.border,
    borderRadius: 999,
    height: 10,
    marginTop: 8,
    overflow: "hidden",
  },
  safeArea: {
    backgroundColor: COLORS.appBg,
    flex: 1,
  },
  screenScroll: {
    padding: 14,
    paddingBottom: 32,
  },
  secondaryAction: {
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderColor: COLORS.borderStrong,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  secondaryActionFull: {
    alignItems: "center",
    backgroundColor: COLORS.surfaceSubtle,
    borderColor: COLORS.borderStrong,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 4,
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  secondaryActionText: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: "800",
  },
  sectionHeading: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  sectionHint: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: "700",
  },
  sectionTitle: {
    color: COLORS.heading,
    fontSize: 18,
    fontWeight: "800",
    lineHeight: 24,
  },
  settingCopy: {
    flex: 1,
    gap: 6,
    minWidth: 0,
  },
  settingRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 16,
  },
  setupPanel: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: 8,
    borderWidth: 1,
    gap: 12,
    padding: 16,
  },
  signalCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: 8,
    borderWidth: 1,
    gap: 12,
    minHeight: 158,
    padding: 14,
  },
  signalCardWatch: {
    borderColor: "#e2c58f",
  },
  signalGrid: {
    gap: 10,
  },
  signalState: {
    color: COLORS.accentDark,
    fontSize: 15,
    fontWeight: "800",
    marginTop: 4,
  },
  signalStateWatch: {
    color: COLORS.warning,
  },
  sparkDot: {
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    height: 5,
    width: 5,
  },
  sparkDotMuted: {
    backgroundColor: COLORS.borderStrong,
  },
  sparkDotWatch: {
    backgroundColor: COLORS.warning,
  },
  sparkline: {
    alignItems: "flex-start",
    flexDirection: "row",
    gap: 5,
    height: 40,
  },
  stack: {
    gap: 12,
  },
  statusBody: {
    color: COLORS.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  statusPanel: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: 8,
    borderWidth: 1,
    gap: 8,
    padding: 16,
  },
  statusTitle: {
    color: COLORS.heading,
    fontSize: 24,
    fontWeight: "800",
    lineHeight: 30,
  },
  steadinessBar: {
    backgroundColor: COLORS.accent,
    borderRadius: 999,
    width: "100%",
  },
  steadinessBarWatch: {
    backgroundColor: COLORS.warning,
  },
  steadinessChart: {
    alignItems: "flex-end",
    flexDirection: "row",
    gap: 10,
    height: 150,
  },
  steadinessColumn: {
    alignItems: "center",
    flex: 1,
    gap: 8,
    height: "100%",
  },
  steadinessTrack: {
    backgroundColor: COLORS.surfaceSubtle,
    borderRadius: 999,
    flex: 1,
    justifyContent: "flex-end",
    overflow: "hidden",
    width: "100%",
  },
  textInput: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.borderStrong,
    borderRadius: 8,
    borderWidth: 1,
    color: COLORS.text,
    fontSize: 16,
    minHeight: 48,
    paddingHorizontal: 12,
  },
  topbar: {
    alignItems: "center",
    backgroundColor: COLORS.surface,
    borderBottomColor: COLORS.border,
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: 12,
    padding: 14,
  },
  topbarTitle: {
    color: COLORS.heading,
    fontSize: 18,
    fontWeight: "800",
    lineHeight: 24,
  },
});
