import { app, BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { registerDailyFeatureIpc } from "./dailyFeatureIpc";
import { registerLiveStatsIpc, type LiveStatsIpcRegistration } from "./liveStatsIpc";
import { createMainWindowOptions, getRendererDevServerUrl } from "./window";

const currentFilePath = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFilePath);
let liveStatsIpcRegistration: LiveStatsIpcRegistration | undefined;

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
  const dailyFeatureRuntime = registerDailyFeatureIpc({ userDataPath: app.getPath("userData") });
  liveStatsIpcRegistration = registerLiveStatsIpc(undefined, {
    closedSessionSink: dailyFeatureRuntime.dayStateStore,
  });
  openMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      openMainWindow();
    }
  });
});

app.on("before-quit", () => {
  liveStatsIpcRegistration?.stop();
  liveStatsIpcRegistration = undefined;
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
