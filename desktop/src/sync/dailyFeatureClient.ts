export const DEMO_USER_ID = "usr_demo_001";
export const DEMO_DEVICE_ID = "dev_demo_001";
export const DAILY_FEATURE_SCHEMA_VERSION = "2026-07-04";

const PROHIBITED_RAW_FIELDS = new Set([
  "text",
  "raw_text",
  "keys",
  "key_sequence",
  "mouse_coordinates",
  "window_title",
  "document_name",
]);

export type FeatureGroups = Record<string, Record<string, number>>;

export interface DailyFeatureVector {
  user_id: string;
  device_id: string;
  date: string;
  schema_version: string;
  feature_groups: FeatureGroups;
  quality: {
    usable_day: boolean;
    session_count: number;
    source: string;
  };
}

export interface IngestDailyFeatureResponse {
  status: "accepted";
  user_id: string;
  date: string;
}

export interface DailyFeatureReadback {
  user_id: string;
  daily_feature: DailyFeatureVector;
}

export interface DailyFeatureHistoryReadback {
  user_id: string;
  daily_features: DailyFeatureVector[];
}

export type SelfStatusTier = "tier_0" | "tier_1" | "tier_2";

export interface CaregiverDisclosure {
  shared: boolean;
  display_name: string | null;
}

export interface SelfStatusReadback {
  user_id: string;
  tier: SelfStatusTier;
  caregiver_disclosure: CaregiverDisclosure;
  // True when a Tier 2 change is present with a consenting caregiver and no email
  // has been sent yet — the dashboard shows the user-initiated notify action only then.
  alert_available: boolean;
}

export interface DetectionTrajectoryPoint {
  date: string;
  tier: SelfStatusTier;
  composite_z: number;
  drifting_feature_groups: string[];
}

export interface DetectionTrajectoryReadback {
  user_id: string;
  detector: string;
  points: DetectionTrajectoryPoint[];
}

export type Tier2AlertSendStatus = "sent" | "duplicate" | "failed" | "unavailable";

export interface Tier2AlertSendResult {
  status: Tier2AlertSendStatus;
  detail: string;
}

export interface InviteCaregiverRequest {
  user_id?: string;
  caregiver_email: string;
  display_name: string;
}

export interface InviteCaregiverResponse {
  user_id: string;
  magic_link_url: string;
  accepted: boolean;
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface DailyFeatureClientConfig {
  apiBaseUrl: string;
  ingestionSecret: string;
  fetchImpl?: FetchLike;
  now?: () => Date;
}

export interface DailyFeatureClient {
  sendDailyFeature: (payload: DailyFeatureVector) => Promise<IngestDailyFeatureResponse>;
  sendCannedDailyFeature: () => Promise<IngestDailyFeatureResponse>;
  fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
  fetchDailyFeatureHistory: () => Promise<DailyFeatureHistoryReadback>;
  fetchSelfStatus: () => Promise<SelfStatusReadback>;
  fetchDetectionTrajectory: () => Promise<DetectionTrajectoryReadback>;
  sendTier2Alert: () => Promise<Tier2AlertSendResult>;
  inviteCaregiver: (payload: InviteCaregiverRequest) => Promise<InviteCaregiverResponse>;
}

export class DailyFeatureClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DailyFeatureClientError";
  }
}

export function createCannedDailyFeatureVector(now = new Date()): DailyFeatureVector {
  return {
    user_id: DEMO_USER_ID,
    device_id: DEMO_DEVICE_ID,
    date: now.toISOString().slice(0, 10),
    schema_version: DAILY_FEATURE_SCHEMA_VERSION,
    feature_groups: {
      keystroke: {
        flight_time_median_ms: 120,
        flight_time_iqr_ms: 40,
        hold_time_median_ms: 80,
        hold_time_iqr_ms: 20,
        typing_speed_keys_per_min: 180,
        backspace_rate_per_100_keys: 4.5,
        pause_rate_per_100_keys: 3,
      },
      mouse: {
        movement_speed_mean: 420,
        movement_speed_variability: 110,
        path_efficiency: 0.74,
        pause_count: 22,
        pause_duration_mean_ms: 850,
        click_rate_per_min: 3.2,
        movement_count: 480,
      },
      usage: {
        active_minutes: 96,
        session_count: 4,
        session_length_mean_minutes: 24,
        routine_variability: 0.18,
      },
    },
    quality: {
      usable_day: true,
      session_count: 4,
      source: "demo_data",
    },
  };
}

export function createDailyFeatureClient(config: DailyFeatureClientConfig): DailyFeatureClient {
  const baseUrl = config.apiBaseUrl.replace(/\/+$/, "");
  const fetchImpl = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const now = config.now ?? (() => new Date());

  const sendDailyFeature = async (
    payload: DailyFeatureVector,
  ): Promise<IngestDailyFeatureResponse> => {
    if (!config.ingestionSecret) {
      throw new DailyFeatureClientError("INGESTION_AUTH_SECRET is required to send a vector.");
    }

    const response = await fetchApi(fetchImpl, `${baseUrl}/v1/ingest/daily-features`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.ingestionSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    return parseJsonResponse<IngestDailyFeatureResponse>(response);
  };

  return {
    sendDailyFeature,

    async sendCannedDailyFeature(): Promise<IngestDailyFeatureResponse> {
      return sendDailyFeature(createCannedDailyFeatureVector(now()));
    },

    async fetchLatestDailyFeature(): Promise<DailyFeatureReadback> {
      const response = await fetchApi(
        fetchImpl,
        `${baseUrl}/v1/users/${DEMO_USER_ID}/daily-features/latest`,
        { method: "GET" },
      );

      return parseJsonResponse<DailyFeatureReadback>(response);
    },

    async fetchDailyFeatureHistory(): Promise<DailyFeatureHistoryReadback> {
      const response = await fetchApi(
        fetchImpl,
        `${baseUrl}/v1/users/${DEMO_USER_ID}/daily-features`,
        { method: "GET" },
      );

      return parseJsonResponse<DailyFeatureHistoryReadback>(response);
    },

    async fetchSelfStatus(): Promise<SelfStatusReadback> {
      const response = await fetchApi(
        fetchImpl,
        `${baseUrl}/v1/users/${DEMO_USER_ID}/self-status`,
        {
          method: "GET",
        },
      );

      return parseJsonResponse<SelfStatusReadback>(response);
    },

    async fetchDetectionTrajectory(): Promise<DetectionTrajectoryReadback> {
      const response = await fetchApi(
        fetchImpl,
        `${baseUrl}/v1/users/${DEMO_USER_ID}/detection/trajectory`,
        { method: "GET" },
      );

      return parseJsonResponse<DetectionTrajectoryReadback>(response);
    },

    async sendTier2Alert(): Promise<Tier2AlertSendResult> {
      const response = await fetchApi(
        fetchImpl,
        `${baseUrl}/v1/users/${DEMO_USER_ID}/tier2-alert/send`,
        { method: "POST" },
      );

      return parseJsonResponse<Tier2AlertSendResult>(response);
    },

    async inviteCaregiver(payload: InviteCaregiverRequest): Promise<InviteCaregiverResponse> {
      const response = await fetchApi(fetchImpl, `${baseUrl}/v1/demo/invite-caregiver`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          user_id: payload.user_id ?? DEMO_USER_ID,
          caregiver_email: payload.caregiver_email,
          display_name: payload.display_name,
        }),
      });

      return parseJsonResponse<InviteCaregiverResponse>(response);
    },
  };
}

async function fetchApi(fetchImpl: FetchLike, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetchImpl(url, init);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "network request failed";
    throw new DailyFeatureClientError(
      `API request failed. Check that the API is running and reachable at ${url}. ${detail}`,
    );
  }
}

export function hasProhibitedRawFields(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some((item) => hasProhibitedRawFields(item));
  }

  if (value && typeof value === "object") {
    return Object.entries(value).some(
      ([key, nestedValue]) => PROHIBITED_RAW_FIELDS.has(key) || hasProhibitedRawFields(nestedValue),
    );
  }

  return false;
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw new DailyFeatureClientError(
      `API request failed with status ${response.status}.${await readErrorDetail(response)}`,
    );
  }

  return (await response.json()) as T;
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as unknown;
    const message = extractErrorMessage(body);
    return message ? ` ${message}` : "";
  } catch {
    return "";
  }
}

function extractErrorMessage(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const record = value as Record<string, unknown>;
  for (const key of ["message", "detail", "error"]) {
    const field = record[key];
    if (typeof field === "string" && field.trim().length > 0) {
      return field.trim();
    }
  }

  return undefined;
}
