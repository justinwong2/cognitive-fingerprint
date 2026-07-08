import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

import {
  CONSENT_CHANNELS,
  DAILY_FEATURE_CHANNELS,
  LIVE_STATS_CHANNELS,
  UI_CHANNELS,
} from "../shared/ipcChannels";
import type { LiveInputStats } from "../features/capture";
import type {
  ApplicationResetDecision,
  CaregiverInviteDecision,
  ConsentDecision,
} from "../main/consentIpc";
import type { ConsentSetupProfile } from "../sync/consentStore";
import type {
  DailyFeatureHistoryReadback,
  DailyFeatureReadback,
  DashboardModel,
  IngestDailyFeatureResponse,
  InviteCaregiverRequest,
  InviteCaregiverResponse,
} from "../sync/dailyFeatureClient";

export interface CognitiveFingerprintRuntimeApi {
  status: "ready";
  consent: {
    getStatus: () => Promise<ConsentDecision>;
    grant: (setupProfile?: ConsentSetupProfile) => Promise<ConsentDecision>;
    decline: () => Promise<ConsentDecision>;
    sendCaregiverInvite: () => Promise<CaregiverInviteDecision>;
    resetApplication: () => Promise<ApplicationResetDecision>;
  };
  profile: {
    displayName: string;
  };
  dailyFeatures: {
    flushNow: () => Promise<IngestDailyFeatureResponse>;
    uploadTodayDailyFeature: () => Promise<IngestDailyFeatureResponse>;
    fetchLatestDailyFeature: () => Promise<DailyFeatureReadback>;
    fetchDailyFeatureHistory: () => Promise<DailyFeatureHistoryReadback>;
    fetchDashboard: () => Promise<DashboardModel>;
    inviteCaregiver: (payload: InviteCaregiverRequest) => Promise<InviteCaregiverResponse>;
  };
  liveStats: {
    fetchCurrentLiveStats: () => Promise<LiveInputStats>;
    onLiveStatsUpdate: (listener: (stats: LiveInputStats) => void) => () => void;
  };
  ui: {
    confirm: (message: string) => Promise<boolean>;
  };
}

const runtimeApi: CognitiveFingerprintRuntimeApi = {
  status: "ready",
  consent: {
    getStatus: () => ipcRenderer.invoke(CONSENT_CHANNELS.get) as Promise<ConsentDecision>,
    grant: (setupProfile) =>
      ipcRenderer.invoke(CONSENT_CHANNELS.grant, setupProfile) as Promise<ConsentDecision>,
    decline: () => ipcRenderer.invoke(CONSENT_CHANNELS.decline) as Promise<ConsentDecision>,
    sendCaregiverInvite: () =>
      ipcRenderer.invoke(CONSENT_CHANNELS.sendCaregiverInvite) as Promise<CaregiverInviteDecision>,
    resetApplication: () =>
      ipcRenderer.invoke(CONSENT_CHANNELS.resetApplication) as Promise<ApplicationResetDecision>,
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
      ipcRenderer.invoke(
        DAILY_FEATURE_CHANNELS.fetchHistory,
      ) as Promise<DailyFeatureHistoryReadback>,
    fetchDashboard: () =>
      ipcRenderer.invoke(DAILY_FEATURE_CHANNELS.fetchDashboard) as Promise<DashboardModel>,
    inviteCaregiver: (payload) =>
      ipcRenderer.invoke(
        DAILY_FEATURE_CHANNELS.inviteCaregiver,
        payload,
      ) as Promise<InviteCaregiverResponse>,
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
  ui: {
    confirm: (message) => ipcRenderer.invoke(UI_CHANNELS.confirm, message) as Promise<boolean>,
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
