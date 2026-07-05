import { BrowserWindow, ipcMain } from "electron";

import {
  createInputCapture,
  createLiveStatsBroadcaster,
  type InputCapture,
  type LiveStatsBroadcaster,
  type LiveInputStats,
} from "../features/capture";
import { LIVE_STATS_CHANNELS } from "../shared/ipcChannels";

export interface LiveStatsIpcRegistration {
  broadcaster: LiveStatsBroadcaster;
  capture: InputCapture;
  stop: () => void;
}

export function registerLiveStatsIpc(
  capture: InputCapture = createInputCapture(),
): LiveStatsIpcRegistration {
  const broadcaster = createLiveStatsBroadcaster(capture, broadcastLiveStats);

  ipcMain.handle(LIVE_STATS_CHANNELS.fetchCurrent, () => broadcaster.getSnapshot());

  void capture.start().catch(() => {
    capture.stop();
    console.error("Global input capture startup failed.");
  });

  return {
    broadcaster,
    capture,
    stop(): void {
      broadcaster.stop();
      capture.stop();
      ipcMain.removeHandler(LIVE_STATS_CHANNELS.fetchCurrent);
    },
  };
}

function broadcastLiveStats(stats: LiveInputStats): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(LIVE_STATS_CHANNELS.updated, stats);
    }
  }
}
