import { app, ipcMain } from "electron";

import { DAILY_FEATURE_CHANNELS } from "../shared/ipcChannels";
import { JsonDayStateStore, loadOrCreateDeviceId, localDateForTimestamp } from "../sync/dayStore";
import {
  createDailyFeatureClient,
  type DailyFeatureClient,
  type IngestDailyFeatureResponse,
} from "../sync/dailyFeatureClient";

export interface DailyFeatureRuntime {
  dayStateStore: JsonDayStateStore;
  uploadTodayDailyFeature: () => Promise<IngestDailyFeatureResponse>;
  fetchLatestDailyFeature: DailyFeatureClient["fetchLatestDailyFeature"];
}

export interface DailyFeatureRuntimeOptions {
  client?: DailyFeatureClient;
  dayStateStore?: JsonDayStateStore;
  userDataPath?: string;
  now?: () => Date;
  loadDeviceId?: () => Promise<string>;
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

  return {
    dayStateStore,
    async uploadTodayDailyFeature() {
      const deviceId = await getDeviceId();
      const localDate = localDateForTimestamp(now().getTime());
      const payload = await dayStateStore.buildDailyFeatureVector(localDate, deviceId);
      return client.sendDailyFeature(payload);
    },
    fetchLatestDailyFeature: () => client.fetchLatestDailyFeature(),
  };
}

export function registerDailyFeatureIpc(
  options: DailyFeatureRuntimeOptions = {},
): DailyFeatureRuntime {
  const runtime = createDailyFeatureRuntime(options);

  ipcMain.handle(DAILY_FEATURE_CHANNELS.uploadToday, async () => runtime.uploadTodayDailyFeature());
  ipcMain.handle(DAILY_FEATURE_CHANNELS.fetchLatest, async () => runtime.fetchLatestDailyFeature());

  return runtime;
}
