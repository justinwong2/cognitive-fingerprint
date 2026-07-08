import { app, ipcMain } from "electron";

import { DAILY_FEATURE_CHANNELS, DETECTION_CHANNELS } from "../shared/ipcChannels";
import { JsonDayStateStore, loadOrCreateDeviceId, localDateForTimestamp } from "../sync/dayStore";
import {
  createDailyFeatureClient,
  type DailyFeatureClient,
  type IngestDailyFeatureResponse,
} from "../sync/dailyFeatureClient";

export const DEFAULT_PERIODIC_FLUSH_INTERVAL_MS = 15 * 60 * 1_000;

export interface DailyFeatureRuntime {
  dayStateStore: JsonDayStateStore;
  flushNow: () => Promise<IngestDailyFeatureResponse>;
  uploadTodayDailyFeature: () => Promise<IngestDailyFeatureResponse>;
  fetchLatestDailyFeature: DailyFeatureClient["fetchLatestDailyFeature"];
  fetchDailyFeatureHistory: DailyFeatureClient["fetchDailyFeatureHistory"];
  fetchSelfStatus: DailyFeatureClient["fetchSelfStatus"];
  fetchDetectionTrajectory: DailyFeatureClient["fetchDetectionTrajectory"];
  sendTier2Alert: DailyFeatureClient["sendTier2Alert"];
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
    ingestionSecret: env.INGESTION_AUTH_SECRET ?? "",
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
    fetchDetectionTrajectory: () => client.fetchDetectionTrajectory(),
    sendTier2Alert: () => client.sendTier2Alert(),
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
  ipcMain.handle(DETECTION_CHANNELS.fetchSelfStatus, async () => runtime.fetchSelfStatus());
  ipcMain.handle(DETECTION_CHANNELS.fetchTrajectory, async () =>
    runtime.fetchDetectionTrajectory(),
  );
  ipcMain.handle(DETECTION_CHANNELS.sendTier2Alert, async () => runtime.sendTier2Alert());

  return runtime;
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
