import { SessionFeatureTracker } from "./session";

export type NativeInputHookEvent = "keydown" | "keyup" | "mousemove" | "mousedown" | "mouseup";

export type CapturedInputEvent =
  | {
      type: "key-down";
      keycode: number;
      timestamp: number;
      shiftKey?: boolean;
      ctrlKey?: boolean;
      altKey?: boolean;
      metaKey?: boolean;
    }
  | {
      type: "key-up";
      keycode: number;
      timestamp: number;
    }
  | {
      type: "mouse-move";
      x: number;
      y: number;
      timestamp: number;
    }
  | {
      type: "mouse-down";
      button?: number | string;
      x: number;
      y: number;
      timestamp: number;
    }
  | {
      type: "mouse-up";
      button?: number | string;
      x: number;
      y: number;
      timestamp: number;
    };

export interface LiveInputStats {
  keystrokeCount: number;
  flightTimeMedianMs: number | null;
  mouseMovementCount: number;
  mouseSpeedMean: number | null;
  mousePauseCount: number;
  clickRatePerMin: number;
  updatedAt: number | null;
  captureStatus?: "starting" | "active" | "failed";
}

export interface NativeInputHook {
  on: (event: NativeInputHookEvent, listener: (event: unknown) => void) => this | void;
  off?: (event: NativeInputHookEvent, listener: (event: unknown) => void) => this | void;
  removeListener?: (event: NativeInputHookEvent, listener: (event: unknown) => void) => this | void;
  start: () => Promise<void> | void;
  stop?: () => Promise<void> | void;
}

export interface InputCapture {
  start: () => Promise<void>;
  stop: () => void;
  subscribe: (listener: (event: CapturedInputEvent) => void) => () => void;
  publishForTest: (event: CapturedInputEvent) => void;
}

interface InputCaptureOptions {
  hook?: NativeInputHook;
  hookFactory?: () => NativeInputHook | Promise<NativeInputHook>;
  now?: () => number;
}

const NATIVE_EVENTS = ["keydown", "keyup", "mousemove", "mousedown", "mouseup"] as const;
const MIN_PLAUSIBLE_WALL_CLOCK_TIMESTAMP_MS = Date.UTC(2000, 0, 1);

export function createInputCapture(options: InputCaptureOptions = {}): InputCapture {
  const now = options.now ?? Date.now;
  const subscribers = new Set<(event: CapturedInputEvent) => void>();
  const nativeListeners = new Map<NativeInputHookEvent, (event: unknown) => void>();
  let hook = options.hook;
  let started = false;
  let nativeMonotonicOffsetMs: number | undefined;

  const publish = (event: CapturedInputEvent): void => {
    for (const subscriber of subscribers) {
      subscriber(event);
    }
  };

  return {
    async start(): Promise<void> {
      if (started) {
        return;
      }

      hook = hook ?? (await (options.hookFactory ?? createUiohookNativeHook)());

      for (const eventName of NATIVE_EVENTS) {
        const listener = (nativeEvent: unknown): void => {
          const nativeTimestamp = readNumberProperty(nativeEvent, "time");
          const event = normalizeNativeInputEvent(
            eventName,
            nativeEvent,
            nativeTimestamp === undefined
              ? now()
              : normalizeNativeTimestamp(
                  nativeTimestamp,
                  now,
                  (offset) => {
                    nativeMonotonicOffsetMs = offset;
                  },
                  nativeMonotonicOffsetMs,
                ),
          );
          if (event) {
            publish(event);
          }
        };
        nativeListeners.set(eventName, listener);
        hook.on(eventName, listener);
      }

      await hook.start();
      started = true;
    },

    stop(): void {
      if (!hook) {
        return;
      }

      for (const [eventName, listener] of nativeListeners) {
        detachNativeListener(hook, eventName, listener);
      }
      nativeListeners.clear();
      if (started) {
        void hook.stop?.();
      }
      started = false;
    },

    subscribe(listener: (event: CapturedInputEvent) => void): () => void {
      subscribers.add(listener);

      return () => {
        subscribers.delete(listener);
      };
    },

    publishForTest(event: CapturedInputEvent): void {
      publish(event);
    },
  };
}

function normalizeNativeTimestamp(
  nativeTimestamp: number,
  now: () => number,
  rememberOffset: (offset: number) => void,
  existingOffset?: number,
): number {
  if (nativeTimestamp >= MIN_PLAUSIBLE_WALL_CLOCK_TIMESTAMP_MS) {
    return nativeTimestamp;
  }

  const offset = existingOffset ?? now() - nativeTimestamp;
  if (existingOffset === undefined) {
    rememberOffset(offset);
  }

  return nativeTimestamp + offset;
}

export class LiveInputStatsTracker {
  private readonly sessionTracker: SessionFeatureTracker;

  constructor(options: ConstructorParameters<typeof SessionFeatureTracker>[0] = {}) {
    this.sessionTracker = new SessionFeatureTracker(options);
  }

  ingest(event: CapturedInputEvent): LiveInputStats | undefined {
    this.sessionTracker.ingest(event);

    if (event.type === "key-up" || event.type === "key-down" || hasMouseCoordinates(event)) {
      return this.getSnapshot();
    }

    return undefined;
  }

  forceCloseCurrentSession(endedAt?: number): LiveInputStats | undefined {
    const closedSession = this.sessionTracker.forceCloseCurrentSession(endedAt);
    return closedSession ? this.getSnapshot() : undefined;
  }

  getSnapshot(): LiveInputStats {
    const currentSession = this.sessionTracker.getCurrentSession();

    return {
      keystrokeCount: currentSession?.keystrokeCount ?? 0,
      flightTimeMedianMs: currentSession?.flightTimeMedianMs ?? null,
      mouseMovementCount: currentSession?.mouseMovementCount ?? 0,
      mouseSpeedMean: currentSession?.mouseSpeedMean ?? null,
      mousePauseCount: currentSession?.mousePauseCount ?? 0,
      clickRatePerMin: currentSession?.clickRatePerMin ?? 0,
      updatedAt: currentSession?.updatedAt ?? null,
    };
  }
}

export interface LiveStatsBroadcaster {
  forceCloseCurrentSession: (endedAt?: number) => LiveInputStats | undefined;
  getSnapshot: () => LiveInputStats;
  setCaptureStatus: (status: LiveInputStats["captureStatus"]) => LiveInputStats;
  stop: () => void;
}

export function createLiveStatsBroadcaster(
  capture: InputCapture,
  publishStats: (stats: LiveInputStats) => void,
): LiveStatsBroadcaster {
  const tracker = new LiveInputStatsTracker();
  let captureStatus: LiveInputStats["captureStatus"] = "starting";
  const unsubscribe = capture.subscribe((event) => {
    const stats = tracker.ingest(event);
    if (stats) {
      publishStats({ ...stats, captureStatus });
    }
  });

  return {
    forceCloseCurrentSession(endedAt?: number): LiveInputStats | undefined {
      const stats = tracker.forceCloseCurrentSession(endedAt);
      if (stats) {
        publishStats({ ...stats, captureStatus });
      }
      return stats;
    },
    getSnapshot: () => ({ ...tracker.getSnapshot(), captureStatus }),
    setCaptureStatus(status: LiveInputStats["captureStatus"]): LiveInputStats {
      captureStatus = status;
      const stats = { ...tracker.getSnapshot(), captureStatus };
      publishStats(stats);
      return stats;
    },
    stop: unsubscribe,
  };
}

async function createUiohookNativeHook(): Promise<NativeInputHook> {
  const { uIOhook } = (await import("uiohook-napi")) as { uIOhook: NativeInputHook };
  return uIOhook;
}

function normalizeNativeInputEvent(
  eventName: NativeInputHookEvent,
  nativeEvent: unknown,
  timestamp: number,
): CapturedInputEvent | undefined {
  if (eventName === "keydown" || eventName === "keyup") {
    const keycode = readNumberProperty(nativeEvent, "keycode");
    if (keycode === undefined) {
      return undefined;
    }

    if (eventName === "keyup") {
      return { type: "key-up", keycode, timestamp };
    }

    // Modifier flags are needed by the linguistic text buffer to map
    // scancodes to characters and to end segments on chorded shortcuts.
    return {
      type: "key-down",
      keycode,
      timestamp,
      shiftKey: readBooleanProperty(nativeEvent, "shiftKey") ?? false,
      ctrlKey: readBooleanProperty(nativeEvent, "ctrlKey") ?? false,
      altKey: readBooleanProperty(nativeEvent, "altKey") ?? false,
      metaKey: readBooleanProperty(nativeEvent, "metaKey") ?? false,
    };
  }

  const x = readNumberProperty(nativeEvent, "x");
  const y = readNumberProperty(nativeEvent, "y");
  if (x === undefined || y === undefined) {
    return undefined;
  }

  if (eventName === "mousemove") {
    return { type: "mouse-move", x, y, timestamp };
  }

  return {
    type: eventName === "mousedown" ? "mouse-down" : "mouse-up",
    button: readButtonProperty(nativeEvent),
    x,
    y,
    timestamp,
  };
}

function hasMouseCoordinates(
  event: CapturedInputEvent,
): event is Extract<CapturedInputEvent, { type: "mouse-move" | "mouse-down" | "mouse-up" }> {
  return "x" in event && "y" in event;
}

function detachNativeListener(
  hook: NativeInputHook,
  eventName: NativeInputHookEvent,
  listener: (event: unknown) => void,
): void {
  if (hook.off) {
    hook.off(eventName, listener);
    return;
  }

  hook.removeListener?.(eventName, listener);
}

function readNumberProperty(value: unknown, key: string): number | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }

  const property = (value as Record<string, unknown>)[key];
  return typeof property === "number" && Number.isFinite(property) ? property : undefined;
}

function readBooleanProperty(value: unknown, key: string): boolean | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }

  const property = (value as Record<string, unknown>)[key];
  return typeof property === "boolean" ? property : undefined;
}

function readButtonProperty(value: unknown): number | string | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }

  const button = (value as Record<string, unknown>).button;
  if (typeof button === "number" && Number.isFinite(button)) {
    return button;
  }

  return typeof button === "string" ? button : undefined;
}
