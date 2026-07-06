import { app, BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  registerDailyFeatureIpc,
  startPeriodicDailyFeatureFlush,
  type PeriodicDailyFeatureFlushRegistration,
} from "./dailyFeatureIpc";
import { createConsentController, registerConsentIpc } from "./consentIpc";
import { registerLiveStatsIpc, type LiveStatsIpcRegistration } from "./liveStatsIpc";
import {
  createElectronTier2Notifier,
  startSelfStatusPolling,
  type SelfStatusPollRegistration,
} from "./selfStatusPoll";
import { createMainWindowOptions, getRendererDevServerUrl } from "./window";
import { JsonConsentStore } from "../sync/consentStore";

// A broken stdout/stderr pipe (e.g. the launching terminal or parent process
// closed its end) must never crash the main process. Node emits these as async
// error events, so they escape try/catch around the log/send call site.
function ignoreBrokenPipe(stream: NodeJS.WriteStream): void {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") {
      return;
    }
    throw error;
  });
}
ignoreBrokenPipe(process.stdout);
ignoreBrokenPipe(process.stderr);

const currentFilePath = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFilePath);
let liveStatsIpcRegistration: LiveStatsIpcRegistration | undefined;
let periodicDailyFeatureFlushRegistration: PeriodicDailyFeatureFlushRegistration | undefined;
let selfStatusPollRegistration: SelfStatusPollRegistration | undefined;

export async function createMainWindow(): Promise<BrowserWindow> {
  const preloadPath = path.join(currentDirectory, "../preload/index.cjs");
  const iconPath = path.resolve(currentDirectory, "../../src/renderer/assets/logo.png");
  const mainWindow = new BrowserWindow(createMainWindowOptions(preloadPath, iconPath));
  const rendererDevServerUrl = getRendererDevServerUrl(process.env);

  if (rendererDevServerUrl) {
    await mainWindow.loadURL(rendererDevServerUrl);
  } else {
    await mainWindow.loadFile(path.join(currentDirectory, "../renderer/index.html"));
  }

  return mainWindow;
}

function openMainWindow(): void {
  void createMainWindow().catch(() => {
    console.error("Electron window startup failed.");
  });
}

void app.whenReady().then(async () => {
  const userDataPath = app.getPath("userData");
  const dailyFeatureRuntime = registerDailyFeatureIpc({
    userDataPath,
    async forceCloseCurrentSession() {
      const closedSession =
        await liveStatsIpcRegistration?.sessionRecorder?.forceCloseCurrentSession();
      liveStatsIpcRegistration?.broadcaster.forceCloseCurrentSession();
      return closedSession;
    },
  });
  // The global input hook, uploads, and self-status polling must never start before
  // the user has consented. This function is the only place they start, and the consent
  // controller guarantees it runs at most once.
  const startCapturePipeline = (): void => {
    liveStatsIpcRegistration = registerLiveStatsIpc(undefined, {
      closedSessionSink: dailyFeatureRuntime.dayStateStore,
    });
    periodicDailyFeatureFlushRegistration = startPeriodicDailyFeatureFlush(dailyFeatureRuntime);
    selfStatusPollRegistration = startSelfStatusPolling({
      fetchSelfStatus: dailyFeatureRuntime.fetchSelfStatus,
      notifier: createElectronTier2Notifier(),
    });
  };

  const consentController = createConsentController({
    store: new JsonConsentStore({ userDataPath }),
    startCapturePipeline,
    inviteCaregiver: (setupProfile) =>
      dailyFeatureRuntime.inviteCaregiver({
        caregiver_email: setupProfile.caregiver?.email ?? "",
        display_name: setupProfile.display_name,
      }),
  });
  registerConsentIpc(consentController);
  await consentController.initialize();

  openMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      openMainWindow();
    }
  });
});

app.on("before-quit", () => {
  periodicDailyFeatureFlushRegistration?.stop();
  periodicDailyFeatureFlushRegistration = undefined;
  selfStatusPollRegistration?.stop();
  selfStatusPollRegistration = undefined;
  liveStatsIpcRegistration?.stop();
  liveStatsIpcRegistration = undefined;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
