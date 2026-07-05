import { contextBridge, ipcRenderer } from "electron";

import { DAILY_FEATURE_CHANNELS } from "../shared/ipcChannels";
import type { DailyFeatureReadback, IngestDailyFeatureResponse } from "../sync/dailyFeatureClient";

export interface CognitiveFingerprintRuntimeApi {
  status: "ready";
  dailyFeatures: {
    sendCannedDailyFeature: () => Promise<IngestDailyFeatureResponse>;
    fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
  };
}

const runtimeApi: CognitiveFingerprintRuntimeApi = {
  status: "ready",
  dailyFeatures: {
    sendCannedDailyFeature: () =>
      ipcRenderer.invoke(DAILY_FEATURE_CHANNELS.sendCanned) as Promise<IngestDailyFeatureResponse>,
    fetchLatestDailyFeature: () =>
      ipcRenderer.invoke(DAILY_FEATURE_CHANNELS.fetchLatest) as Promise<DailyFeatureReadback>,
  },
};

contextBridge.exposeInMainWorld("cognitiveFingerprint", runtimeApi);
