export type MobileSignalKey = "finger" | "touch" | "linguistic" | "usage";

export type SignalTone = "steady" | "watch" | "muted";

export interface MobileSignalCard {
  key: MobileSignalKey;
  label: string;
  state: string;
  detail: string;
  tone: SignalTone;
  values: readonly number[];
}

export interface MobileSteadinessPoint {
  label: string;
  value: number;
  tier: 0 | 1 | 2;
}

export interface MobileFeatureVector {
  user_id: string;
  device_id: string;
  date: string;
  schema_version: string;
  feature_groups: Record<string, Record<string, number>>;
  quality: {
    usable_day: boolean;
    session_count: number;
    source: string;
  };
}
