import { app, BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  registerDailyFeatureIpc,
  startPeriodicDailyFeatureFlush,
  type PeriodicDailyFeatureFlushRegistration,
} from "./dailyFeatureIpc";
import { registerLiveStatsIpc, type LiveStatsIpcRegistration } from "./liveStatsIpc";
import { createMainWindowOptions, getRendererDevServerUrl } from "./window";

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

export async function createMainWindow(): Promise<BrowserWindow> {
  const preloadPath = path.join(currentDirectory, "../preload/index.cjs");
  const mainWindow = new BrowserWindow(createMainWindowOptions(preloadPath));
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

void app.whenReady().then(() => {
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
  liveStatsIpcRegistration = registerLiveStatsIpc(undefined, {
    closedSessionSink: dailyFeatureRuntime.dayStateStore,
  });
  periodicDailyFeatureFlushRegistration = startPeriodicDailyFeatureFlush(dailyFeatureRuntime);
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
  liveStatsIpcRegistration?.stop();
  liveStatsIpcRegistration = undefined;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
