import { describe, expect, it, vi } from "vitest";

import {
  createInputCapture,
  createLiveStatsBroadcaster,
  type CapturedInputEvent,
  type LiveInputStats,
} from "../src/features/capture";
import { broadcastLiveStats } from "../src/main/liveStatsIpc";
import { LIVE_STATS_CHANNELS } from "../src/shared/ipcChannels";

const { getAllWindows } = vi.hoisted(() => ({
  getAllWindows: vi.fn(),
}));

vi.mock("electron", () => ({
  BrowserWindow: {
    getAllWindows,
  },
  ipcMain: {
    handle: vi.fn(),
    removeHandler: vi.fn(),
  },
}));

describe("live stats broadcaster", () => {
  it("publishes aggregate stats without exposing raw keycodes or coordinates", () => {
    const capture = createInputCapture();
    const sentStats: unknown[] = [];
    const broadcaster = createLiveStatsBroadcaster(capture, (stats) => {
      sentStats.push(stats);
    });

    capture.publishForTest({ type: "key-up", keycode: 30, timestamp: 1000 });
    capture.publishForTest({ type: "key-down", keycode: 31, timestamp: 1120 });
    capture.publishForTest({ type: "mouse-move", x: 10, y: 20, timestamp: 1130 });

    expect(sentStats).toEqual([
      {
        keystrokeCount: 0,
        flightTimeMedianMs: null,
        mouseMovementCount: 0,
        mouseSpeedMean: null,
        mousePauseCount: 0,
        clickRatePerMin: 0,
        updatedAt: 1000,
        captureStatus: "starting",
      },
      {
        keystrokeCount: 1,
        flightTimeMedianMs: 120,
        mouseMovementCount: 0,
        mouseSpeedMean: null,
        mousePauseCount: 0,
        clickRatePerMin: 0,
        updatedAt: 1120,
        captureStatus: "starting",
      },
      {
        keystrokeCount: 1,
        flightTimeMedianMs: 120,
        mouseMovementCount: 0,
        mouseSpeedMean: null,
        mousePauseCount: 0,
        clickRatePerMin: 0,
        updatedAt: 1130,
        captureStatus: "starting",
      },
    ]);
    expect(collectObjectKeys(sentStats)).not.toEqual(expect.arrayContaining(["keycode", "x", "y"]));

    broadcaster.stop();
    capture.publishForTest({
      type: "key-down",
      keycode: 32,
      timestamp: 1300,
    } satisfies CapturedInputEvent);

    expect(sentStats).toHaveLength(3);
  });

  it("skips unavailable renderer windows instead of crashing the main process", () => {
    const stats = makeLiveStats();
    const send = vi.fn();

    getAllWindows.mockReturnValue([
      {
        isDestroyed: () => false,
        webContents: {
          isDestroyed: () => false,
          isCrashed: () => false,
          send,
        },
      },
      {
        isDestroyed: () => false,
        webContents: {
          isDestroyed: () => true,
          isCrashed: () => false,
          send: vi.fn(() => {
            throw new Error("destroyed renderer");
          }),
        },
      },
      {
        isDestroyed: () => false,
        webContents: {
          isDestroyed: () => false,
          isCrashed: () => false,
          send: vi.fn(() => {
            throw new Error("renderer closed during send");
          }),
        },
      },
    ]);

    expect(() => broadcastLiveStats(stats)).not.toThrow();
    expect(send).toHaveBeenCalledWith(LIVE_STATS_CHANNELS.updated, stats);
  });
});

function makeLiveStats(): LiveInputStats {
  return {
    keystrokeCount: 1,
    flightTimeMedianMs: 120,
    mouseMovementCount: 0,
    mouseSpeedMean: null,
    mousePauseCount: 0,
    clickRatePerMin: 0,
    updatedAt: 1000,
  };
}

function collectObjectKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => collectObjectKeys(item));
  }

  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([key, nestedValue]) => [
      key,
      ...collectObjectKeys(nestedValue),
    ]);
  }

  return [];
}
