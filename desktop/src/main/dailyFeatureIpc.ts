import { app, ipcMain } from "electron";

import { DAILY_FEATURE_CHANNELS } from "../shared/ipcChannels";
import {
  JsonDayStateStore,
  loadOrCreateDeviceId,
  loadOrCreateMonitoredUserId,
  localDateForTimestamp,
} from "../sync/dayStore";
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
  fetchSelfStatus: DailyFeatureClient["fetchSelfStatus"];
  inviteCaregiver: DailyFeatureClient["inviteCaregiver"];
}

export interface DailyFeatureRuntimeOptions {
  client?: DailyFeatureClient;
  dayStateStore?: JsonDayStateStore;
  userDataPath?: string;
  now?: () => Date;
  loadDeviceId?: () => Promise<string>;
  loadMonitoredUserId?: () => Promise<string>;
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
  userId?: string,
): DailyFeatureClient {
  return createDailyFeatureClient({
    apiBaseUrl: env.API_BASE_URL ?? "https://cognitive-fingerprint.work.gd",
    ingestionSecret: env.INGESTION_AUTH_SECRET ?? "",
    ...(userId ? { userId } : {}),
  });
}

export function createDailyFeatureRuntime(
  options: DailyFeatureRuntimeOptions = {},
): DailyFeatureRuntime {
  const now = options.now ?? (() => new Date());
  const userDataPath = options.userDataPath ?? app.getPath("userData");
  const dayStateStore = options.dayStateStore ?? new JsonDayStateStore({ userDataPath, now });
  let deviceIdPromise: Promise<string> | undefined;
  let monitoredUserIdPromise: Promise<string> | undefined;
  let clientPromise: Promise<DailyFeatureClient> | undefined;
  const getDeviceId = (): Promise<string> => {
    deviceIdPromise ??=
      options.loadDeviceId?.() ??
      loadOrCreateDeviceId({
        userDataPath,
        now,
      });
    return deviceIdPromise;
  };
  const getMonitoredUserId = (): Promise<string> => {
    monitoredUserIdPromise ??=
      options.loadMonitoredUserId?.() ??
      loadOrCreateMonitoredUserId({
        userDataPath,
        now,
      });
    return monitoredUserIdPromise;
  };
  const getClient = (): Promise<DailyFeatureClient> => {
    if (options.client) {
      return Promise.resolve(options.client);
    }
    clientPromise ??= getMonitoredUserId().then((userId) =>
      createDailyFeatureClientFromEnv(process.env, userId),
    );
    return clientPromise;
  };

  const uploadRolledDailyFeature = async (): Promise<IngestDailyFeatureResponse> => {
    const [deviceId, userId, client] = await Promise.all([
      getDeviceId(),
      getMonitoredUserId(),
      getClient(),
    ]);
    const localDate = localDateForTimestamp(now().getTime());
    const payload = await dayStateStore.buildDailyFeatureVector(localDate, deviceId, userId);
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
    fetchLatestDailyFeature: async () => (await getClient()).fetchLatestDailyFeature(),
    fetchSelfStatus: async () => (await getClient()).fetchSelfStatus(),
    inviteCaregiver: async (payload) => (await getClient()).inviteCaregiver(payload),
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
