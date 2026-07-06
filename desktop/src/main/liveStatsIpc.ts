import { BrowserWindow, ipcMain } from "electron";

import {
  createInputCapture,
  createLiveStatsBroadcaster,
  type InputCapture,
  type LiveStatsBroadcaster,
  type LiveInputStats,
} from "../features/capture";
import { LIVE_STATS_CHANNELS } from "../shared/ipcChannels";
import {
  createSessionFeatureRecorder,
  type ClosedSessionSink,
  type SessionFeatureRecorder,
} from "../sync/sessionRecorder";

export interface LiveStatsIpcRegistration {
  broadcaster: LiveStatsBroadcaster;
  capture: InputCapture;
  sessionRecorder?: SessionFeatureRecorder;
  stop: () => void;
}

export interface LiveStatsIpcOptions {
  closedSessionSink?: ClosedSessionSink;
}

export function registerLiveStatsIpc(
  capture: InputCapture = createInputCapture(),
  options: LiveStatsIpcOptions = {},
): LiveStatsIpcRegistration {
  const broadcaster = createLiveStatsBroadcaster(capture, broadcastLiveStats);
  const sessionRecorder = options.closedSessionSink
    ? createSessionFeatureRecorder(capture, options.closedSessionSink)
    : undefined;

  ipcMain.handle(LIVE_STATS_CHANNELS.fetchCurrent, () => broadcaster.getSnapshot());

  void capture
    .start()
    .then(() => {
      broadcaster.setCaptureStatus("active");
    })
    .catch((error: unknown) => {
      capture.stop();
      broadcaster.setCaptureStatus("failed");
      console.error("Global input capture startup failed.", error);
    });

  return {
    broadcaster,
    capture,
    ...(sessionRecorder ? { sessionRecorder } : {}),
    stop(): void {
      sessionRecorder?.stop();
      broadcaster.stop();
      capture.stop();
      ipcMain.removeHandler(LIVE_STATS_CHANNELS.fetchCurrent);
    },
  };
}

export function broadcastLiveStats(stats: LiveInputStats): void {
  for (const window of BrowserWindow.getAllWindows()) {
    const webContents = window.webContents;
    if (!window.isDestroyed() && !webContents.isDestroyed() && !webContents.isCrashed()) {
      try {
        webContents.send(LIVE_STATS_CHANNELS.updated, stats);
      } catch {
        // Renderer windows can disappear during dev reloads or shutdown; keep capture alive.
      }
    }
  }
}
