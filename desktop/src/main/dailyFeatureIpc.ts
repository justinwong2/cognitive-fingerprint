import { app, ipcMain } from "electron";

import { DAILY_FEATURE_CHANNELS } from "../shared/ipcChannels";
import { JsonDayStateStore, loadOrCreateDeviceId, localDateForTimestamp } from "../sync/dayStore";
import {
  createDailyFeatureClient,
  type DailyFeatureClient,
  type IngestDailyFeatureResponse,
  type InviteCaregiverRequest,
} from "../sync/dailyFeatureClient";

export const DEFAULT_PERIODIC_FLUSH_INTERVAL_MS = 15 * 60 * 1_000;

export interface DailyFeatureRuntime {
  dayStateStore: JsonDayStateStore;
  flushNow: () => Promise<IngestDailyFeatureResponse>;
  uploadTodayDailyFeature: () => Promise<IngestDailyFeatureResponse>;
  fetchLatestDailyFeature: DailyFeatureClient["fetchLatestDailyFeature"];
  fetchDailyFeatureHistory: DailyFeatureClient["fetchDailyFeatureHistory"];
  fetchSelfStatus: DailyFeatureClient["fetchSelfStatus"];
  fetchDashboard: DailyFeatureClient["fetchDashboard"];
  inviteCaregiver: DailyFeatureClient["inviteCaregiver"];
}

export interface DailyFeatureRuntimeOptions {
  client?: DailyFeatureClient;
  dayStateStore?: JsonDayStateStore;
  userDataPath?: string;
  now?: () => Date;
  loadDeviceId?: () => Promise<string>;
  forceCloseCurrentSession?: () => Promise<unknown> | void;
}

export interface PeriodicDailyFeatureFlushRegistration {
  stop: () => void;
}

export interface PeriodicDailyFeatureFlushOptions {
  intervalMs?: number;
  setIntervalImpl?: (handler: () => void, timeout: number) => ReturnType<typeof setInterval>;
  clearIntervalImpl?: (timer: ReturnType<typeof setInterval>) => void;
}

export function createDailyFeatureClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): DailyFeatureClient {
  return createDailyFeatureClient({
    apiBaseUrl: env.API_BASE_URL ?? "http://localhost:8000",
    ingestionSecret: env.INGESTION_AUTH_SECRET ?? "local-dev-secret",
  });
}

export function createDailyFeatureRuntime(
  options: DailyFeatureRuntimeOptions = {},
): DailyFeatureRuntime {
  const client = options.client ?? createDailyFeatureClientFromEnv();
  const now = options.now ?? (() => new Date());
  const userDataPath = options.userDataPath ?? app.getPath("userData");
  const dayStateStore = options.dayStateStore ?? new JsonDayStateStore({ userDataPath, now });
  let deviceIdPromise: Promise<string> | undefined;
  const getDeviceId = (): Promise<string> => {
    deviceIdPromise ??=
      options.loadDeviceId?.() ??
      loadOrCreateDeviceId({
        userDataPath,
        now,
      });
    return deviceIdPromise;
  };

  const uploadRolledDailyFeature = async (): Promise<IngestDailyFeatureResponse> => {
    const deviceId = await getDeviceId();
    const localDate = localDateForTimestamp(now().getTime());
    const payload = await dayStateStore.buildDailyFeatureVector(localDate, deviceId);
    return client.sendDailyFeature(payload);
  };

  const flushNow = async (): Promise<IngestDailyFeatureResponse> => {
    await Promise.resolve(options.forceCloseCurrentSession?.());
    return uploadRolledDailyFeature();
  };

  return {
    dayStateStore,
    flushNow,
    uploadTodayDailyFeature: flushNow,
    fetchLatestDailyFeature: () => client.fetchLatestDailyFeature(),
    fetchDailyFeatureHistory: () => client.fetchDailyFeatureHistory(),
    fetchSelfStatus: () => client.fetchSelfStatus(),
    fetchDashboard: () => client.fetchDashboard(),
    inviteCaregiver: (payload) => client.inviteCaregiver(payload),
  };
}

export function startPeriodicDailyFeatureFlush(
  runtime: Pick<DailyFeatureRuntime, "flushNow">,
  options: PeriodicDailyFeatureFlushOptions = {},
): PeriodicDailyFeatureFlushRegistration {
  const intervalMs = options.intervalMs ?? DEFAULT_PERIODIC_FLUSH_INTERVAL_MS;
  const setIntervalImpl = options.setIntervalImpl ?? setInterval;
  const clearIntervalImpl = options.clearIntervalImpl ?? clearInterval;
  const timer = setIntervalImpl(() => {
    void runtime.flushNow().catch(() => {
      console.error("Periodic daily feature flush failed.");
    });
  }, intervalMs);

  if (hasUnref(timer)) {
    timer.unref();
  }

  return {
    stop(): void {
      clearIntervalImpl(timer);
    },
  };
}

export function registerDailyFeatureIpc(
  options: DailyFeatureRuntimeOptions = {},
): DailyFeatureRuntime {
  const runtime = createDailyFeatureRuntime(options);

  ipcMain.handle(DAILY_FEATURE_CHANNELS.flushNow, async () => runtime.flushNow());
  ipcMain.handle(DAILY_FEATURE_CHANNELS.uploadToday, async () => runtime.flushNow());
  ipcMain.handle(DAILY_FEATURE_CHANNELS.fetchLatest, async () => runtime.fetchLatestDailyFeature());
  ipcMain.handle(DAILY_FEATURE_CHANNELS.fetchHistory, async () =>
    runtime.fetchDailyFeatureHistory(),
  );
  ipcMain.handle(DAILY_FEATURE_CHANNELS.fetchDashboard, async () => runtime.fetchDashboard());
  ipcMain.handle(DAILY_FEATURE_CHANNELS.inviteCaregiver, async (_event, payload: unknown) =>
    runtime.inviteCaregiver(normalizeInviteCaregiverPayload(payload)),
  );

  return runtime;
}

function normalizeInviteCaregiverPayload(payload: unknown): InviteCaregiverRequest {
  if (typeof payload !== "object" || payload === null) {
    throw new Error("Caregiver invite payload is required.");
  }

  const record = payload as Record<string, unknown>;
  const caregiverEmail = normalizeText(record.caregiver_email, 120);
  const displayName = normalizeText(record.display_name, 80);
  const caregiverName = normalizeText(record.caregiver_name, 80);
  const userId = normalizeText(record.user_id, 80);
  if (!caregiverEmail) {
    throw new Error("Caregiver email is required.");
  }

  return {
    caregiver_email: caregiverEmail,
    display_name: displayName || "Your person",
    ...(caregiverName ? { caregiver_name: caregiverName } : {}),
    ...(userId ? { user_id: userId } : {}),
  };
}

function normalizeText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function hasUnref(timer: ReturnType<typeof setInterval>): timer is ReturnType<
  typeof setInterval
> & {
  unref: () => void;
} {
  return (
    typeof timer === "object" &&
    timer !== null &&
    "unref" in timer &&
    typeof timer.unref === "function"
  );
}
