import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

import { DAILY_FEATURE_CHANNELS, LIVE_STATS_CHANNELS } from "../shared/ipcChannels";
import type { LiveInputStats } from "../features/capture";
import type {
  DailyFeatureReadback,
  IngestDailyFeatureResponse,
  LatestDetectionStatus,
} from "../sync/dailyFeatureClient";

export interface CognitiveFingerprintRuntimeApi {
  status: "ready";
  profile: {
    displayName: string;
  };
  dailyFeatures: {
    flushNow: () => Promise<IngestDailyFeatureResponse>;
    uploadTodayDailyFeature: () => Promise<IngestDailyFeatureResponse>;
    fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
    fetchLatestDetectionStatus: () => Promise<LatestDetectionStatus>;
  };
  liveStats: {
    fetchCurrentLiveStats: () => Promise<LiveInputStats>;
    onLiveStatsUpdate: (listener: (stats: LiveInputStats) => void) => () => void;
  };
}

const runtimeApi: CognitiveFingerprintRuntimeApi = {
  status: "ready",
  profile: {
    displayName: getSandboxSafeDisplayName(),
  },
  dailyFeatures: {
    flushNow: () =>
      ipcRenderer.invoke(DAILY_FEATURE_CHANNELS.flushNow) as Promise<IngestDailyFeatureResponse>,
    uploadTodayDailyFeature: () =>
      ipcRenderer.invoke(DAILY_FEATURE_CHANNELS.flushNow) as Promise<IngestDailyFeatureResponse>,
    fetchLatestDailyFeature: () =>
      ipcRenderer.invoke(DAILY_FEATURE_CHANNELS.fetchLatest) as Promise<DailyFeatureReadback>,
    fetchLatestDetectionStatus: () =>
      ipcRenderer.invoke(
        DAILY_FEATURE_CHANNELS.fetchLatestDetection,
      ) as Promise<LatestDetectionStatus>,
  },
  liveStats: {
    fetchCurrentLiveStats: () =>
      ipcRenderer.invoke(LIVE_STATS_CHANNELS.fetchCurrent) as Promise<LiveInputStats>,
    onLiveStatsUpdate: (listener) => {
      const handler = (_event: IpcRendererEvent, stats: LiveInputStats): void => {
        listener(stats);
      };

      ipcRenderer.on(LIVE_STATS_CHANNELS.updated, handler);

      return () => {
        ipcRenderer.removeListener(LIVE_STATS_CHANNELS.updated, handler);
      };
    },
  },
};

contextBridge.exposeInMainWorld("cognitiveFingerprint", runtimeApi);

function getSandboxSafeDisplayName(): string {
  const maybeGlobal = globalThis as {
    process?: {
      env?: {
        USERNAME?: string;
        USER?: string;
      };
    };
  };

  return maybeGlobal.process?.env?.USERNAME ?? maybeGlobal.process?.env?.USER ?? "there";
}
