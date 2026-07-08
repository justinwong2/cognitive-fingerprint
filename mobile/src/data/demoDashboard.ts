import type { MobileSignalCard, MobileSteadinessPoint } from "../types";

export const BASELINE_USABLE_DAYS = 42;
export const DEMO_USABLE_DAYS = 12;

export const STEADINESS_POINTS: readonly MobileSteadinessPoint[] = [
  { label: "Mon", value: 0.18, tier: 0 },
  { label: "Tue", value: 0.24, tier: 0 },
  { label: "Wed", value: 0.1, tier: 0 },
  { label: "Thu", value: 0.34, tier: 0 },
  { label: "Fri", value: 0.28, tier: 0 },
  { label: "Sat", value: 0.42, tier: 0 },
  { label: "Sun", value: 0.2, tier: 0 },
];

export const SIGNAL_CARDS: readonly MobileSignalCard[] = [
  {
    key: "finger",
    label: "Finger rhythm",
    state: "steady",
    detail: "Tap cadence and press duration are close to your usual phone pattern.",
    tone: "steady",
    values: [30, 34, 28, 38, 32, 35, 31],
  },
  {
    key: "touch",
    label: "Touch steadiness",
    state: "steady",
    detail: "Swipes look smooth and direct within this app session.",
    tone: "steady",
    values: [42, 43, 41, 44, 43, 45, 44],
  },
  {
    key: "linguistic",
    label: "Writing clarity",
    state: "local-only later",
    detail: "Phone text analysis is off in this clone unless a local notes module is added.",
    tone: "muted",
    values: [24, 24, 24, 24, 24, 24, 24],
  },
  {
    key: "usage",
    label: "Routine shape",
    state: "context only",
    detail: "Low activity is treated as incomplete context, not as a change by itself.",
    tone: "muted",
    values: [22, 26, 18, 30, 24, 20, 21],
  },
];

export const MEASUREMENT_RULES: readonly {
  title: string;
  body: string;
  note: string;
}[] = [
  {
    title: "Finger rhythm",
    body: "Tap-to-tap cadence, press duration, tap rate, and long pauses.",
    note: "Computed from in-app touch timing only.",
  },
  {
    title: "Touch steadiness",
    body: "Gesture speed, speed variability, directness, and pause clusters.",
    note: "Raw touch positions are discarded after each update.",
  },
  {
    title: "Writing clarity",
    body: "Deferred on phone until a local-only writing surface exists.",
    note: "No typed words are read by this clone.",
  },
  {
    title: "Routine shape",
    body: "Active time and session shape provide context for other signals.",
    note: "Absence is missing data, not decline.",
  },
];
