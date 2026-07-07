import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

import {
  CONSENT_CHANNELS,
  DAILY_FEATURE_CHANNELS,
  LIVE_STATS_CHANNELS,
} from "../shared/ipcChannels";
import type { LiveInputStats } from "../features/capture";
import type { ConsentDecision } from "../main/consentIpc";
import type { ConsentSetupProfile } from "../sync/consentStore";
import type {
  DailyFeatureHistoryReadback,
  DailyFeatureReadback,
  IngestDailyFeatureResponse,
} from "../sync/dailyFeatureClient";

export interface CognitiveFingerprintRuntimeApi {
  status: "ready";
  consent: {
    getStatus: () => Promise<ConsentDecision>;
    grant: (setupProfile?: ConsentSetupProfile) => Promise<ConsentDecision>;
    decline: () => Promise<ConsentDecision>;
  };
  profile: {
    displayName: string;
  };
  dailyFeatures: {
    flushNow: () => Promise<IngestDailyFeatureResponse>;
    uploadTodayDailyFeature: () => Promise<IngestDailyFeatureResponse>;
    fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
    fetchDailyFeatureHistory: () => Promise<DailyFeatureHistoryReadback>;
  };
  liveStats: {
    fetchCurrentLiveStats: () => Promise<LiveInputStats>;
    onLiveStatsUpdate: (listener: (stats: LiveInputStats) => void) => () => void;
  };
}

const runtimeApi: CognitiveFingerprintRuntimeApi = {
  status: "ready",
  consent: {
    getStatus: () => ipcRenderer.invoke(CONSENT_CHANNELS.get) as Promise<ConsentDecision>,
    grant: (setupProfile) =>
      ipcRenderer.invoke(CONSENT_CHANNELS.grant, setupProfile) as Promise<ConsentDecision>,
    decline: () => ipcRenderer.invoke(CONSENT_CHANNELS.decline) as Promise<ConsentDecision>,
  },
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
    fetchDailyFeatureHistory: () =>
      ipcRenderer.invoke(DAILY_FEATURE_CHANNELS.fetchHistory) as Promise<DailyFeatureHistoryReadback>,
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
