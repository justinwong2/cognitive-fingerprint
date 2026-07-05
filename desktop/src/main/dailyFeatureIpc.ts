import { ipcMain } from "electron";

import { DAILY_FEATURE_CHANNELS } from "../shared/ipcChannels";
import { createDailyFeatureClient, type DailyFeatureClient } from "../sync/dailyFeatureClient";

export function createDailyFeatureClientFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): DailyFeatureClient {
  return createDailyFeatureClient({
    apiBaseUrl: env.API_BASE_URL ?? "http://localhost:8000",
    ingestionSecret: env.INGESTION_AUTH_SECRET ?? "",
  });
}

export function registerDailyFeatureIpc(
  client: DailyFeatureClient = createDailyFeatureClientFromEnv(),
): void {
  ipcMain.handle(DAILY_FEATURE_CHANNELS.sendCanned, async () => client.sendCannedDailyFeature());
  ipcMain.handle(DAILY_FEATURE_CHANNELS.fetchLatest, async () => client.fetchLatestDailyFeature());
}
