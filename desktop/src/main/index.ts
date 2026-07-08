import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Tray } from "electron";
import type { Event } from "electron";
import { rm } from "node:fs/promises";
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
import { resolveLogoIconPath } from "./icon";
import { registerAppTray, type AppTrayRegistration, type TrayManagedWindow } from "./tray";
import {
  createMainWindowOptions,
  getRendererDevServerUrl,
  registerFullscreenShortcuts,
} from "./window";
import { UI_CHANNELS } from "../shared/ipcChannels";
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
let mainWindow: BrowserWindow | undefined;
let appTray: Tray | undefined;
let appTrayRegistration: AppTrayRegistration | undefined;

const LOCAL_RESET_DIRS = ["day-state", "identity"] as const;

export async function createMainWindow(): Promise<BrowserWindow> {
  const preloadPath = path.join(currentDirectory, "../preload/index.cjs");
  const iconPath = resolveLogoIconPath(currentDirectory);
  const createdWindow = new BrowserWindow(createMainWindowOptions(preloadPath, iconPath));
  registerFullscreenShortcuts(createdWindow);
  const rendererDevServerUrl = getRendererDevServerUrl(process.env);

  if (rendererDevServerUrl) {
    await createdWindow.loadURL(rendererDevServerUrl);
  } else {
    await createdWindow.loadFile(path.join(currentDirectory, "../renderer/index.html"));
  }

  return createdWindow;
}

function openMainWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    appTrayRegistration?.showWindow();
    return;
  }

  void createMainWindow()
    .then((createdWindow) => {
      mainWindow = createdWindow;
      appTrayRegistration = registerAppTray({
        mainWindow: createTrayManagedWindow(createdWindow),
        tray: getOrCreateTray(resolveLogoIconPath(currentDirectory)),
        menu: Menu,
        quit: () => app.quit(),
      });
    })
    .catch(() => {
      console.error("Electron window startup failed.");
    });
}

function createTrayManagedWindow(window: BrowserWindow): TrayManagedWindow {
  const windowEvents = window as unknown as {
    on: (eventName: "close" | "minimize", listener: (event: Event) => void) => void;
  };

  return {
    focus: () => window.focus(),
    hide: () => window.hide(),
    isDestroyed: () => window.isDestroyed(),
    isMinimized: () => window.isMinimized(),
    on: (eventName, listener) => windowEvents.on(eventName, listener),
    restore: () => window.restore(),
    show: () => window.show(),
  };
}

function getOrCreateTray(iconPath: string): Tray {
  if (appTray) {
    return appTray;
  }

  const trayIcon = nativeImage.createFromPath(iconPath);
  trayIcon.setTemplateImage(false);
  appTray = new Tray(trayIcon);
  return appTray;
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
  const stopCapturePipeline = (): void => {
    periodicDailyFeatureFlushRegistration?.stop();
    periodicDailyFeatureFlushRegistration = undefined;
    selfStatusPollRegistration?.stop();
    selfStatusPollRegistration = undefined;
    liveStatsIpcRegistration?.stop();
    liveStatsIpcRegistration = undefined;
  };

  const consentController = createConsentController({
    store: new JsonConsentStore({ userDataPath }),
    startCapturePipeline,
    stopCapturePipeline,
    clearLocalApplicationData: () => clearLocalApplicationData(userDataPath),
    inviteCaregiver: (setupProfile) =>
      dailyFeatureRuntime.inviteCaregiver({
        caregiver_email: setupProfile.caregiver?.email ?? "",
        display_name: setupProfile.display_name,
        caregiver_name: setupProfile.caregiver?.display_name ?? "",
      }),
  });
  registerConsentIpc(consentController);
  registerConfirmDialogIpc();
  await consentController.initialize();

  openMainWindow();

  app.on("activate", () => {
    openMainWindow();
  });
});

function registerConfirmDialogIpc(): void {
  ipcMain.handle(UI_CHANNELS.confirm, async (event, message: unknown) => {
    if (typeof message !== "string" || !message) {
      return false;
    }

    const parentWindow = BrowserWindow.fromWebContents(event.sender);
    const dialogOptions = {
      type: "question" as const,
      buttons: ["Cancel", "Confirm"],
      defaultId: 1,
      cancelId: 0,
      message,
    };
    const { response } = parentWindow
      ? await dialog.showMessageBox(parentWindow, dialogOptions)
      : await dialog.showMessageBox(dialogOptions);
    return response === 1;
  });
}

async function clearLocalApplicationData(userDataPath: string): Promise<void> {
  await Promise.all(
    LOCAL_RESET_DIRS.map((directoryName) =>
      rm(path.join(userDataPath, directoryName), { recursive: true, force: true }),
    ),
  );
}

app.on("before-quit", () => {
  appTray?.destroy();
  appTray = undefined;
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
