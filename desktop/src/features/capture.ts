export type NativeInputHookEvent = "keydown" | "keyup" | "mousemove" | "mousedown" | "mouseup";

export type CapturedInputEvent =
  | {
      type: "key-down";
      keycode: number;
      timestamp: number;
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
      type: "mouse-down" | "mouse-up";
      button?: number | string;
      x: number;
      y: number;
      timestamp: number;
    };

export interface LiveInputStats {
  keystrokeCount: number;
  flightTimeMedianMs: number | null;
  updatedAt: number | null;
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

export function createInputCapture(options: InputCaptureOptions = {}): InputCapture {
  const now = options.now ?? Date.now;
  const subscribers = new Set<(event: CapturedInputEvent) => void>();
  const nativeListeners = new Map<NativeInputHookEvent, (event: unknown) => void>();
  let hook = options.hook;
  let started = false;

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
          const event = normalizeNativeInputEvent(
            eventName,
            nativeEvent,
            readNumberProperty(nativeEvent, "time") ?? now(),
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

export class LiveInputStatsTracker {
  private readonly flightTimesMs: number[] = [];
  private keystrokeCount = 0;
  private lastKeyUpTimestamp: number | null = null;
  private updatedAt: number | null = null;

  ingest(event: CapturedInputEvent): LiveInputStats | undefined {
    if (event.type === "key-up") {
      this.lastKeyUpTimestamp = event.timestamp;
      this.updatedAt = event.timestamp;
      return this.getSnapshot();
    }

    if (event.type === "key-down") {
      this.keystrokeCount += 1;
      if (this.lastKeyUpTimestamp !== null && event.timestamp >= this.lastKeyUpTimestamp) {
        this.flightTimesMs.push(event.timestamp - this.lastKeyUpTimestamp);
      }
      this.updatedAt = event.timestamp;
      return this.getSnapshot();
    }

    return undefined;
  }

  getSnapshot(): LiveInputStats {
    return {
      keystrokeCount: this.keystrokeCount,
      flightTimeMedianMs: median(this.flightTimesMs),
      updatedAt: this.updatedAt,
    };
  }
}

export interface LiveStatsBroadcaster {
  getSnapshot: () => LiveInputStats;
  stop: () => void;
}

export function createLiveStatsBroadcaster(
  capture: InputCapture,
  publishStats: (stats: LiveInputStats) => void,
): LiveStatsBroadcaster {
  const tracker = new LiveInputStatsTracker();
  const unsubscribe = capture.subscribe((event) => {
    const stats = tracker.ingest(event);
    if (stats) {
      publishStats(stats);
    }
  });

  return {
    getSnapshot: () => tracker.getSnapshot(),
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

    return {
      type: eventName === "keydown" ? "key-down" : "key-up",
      keycode,
      timestamp,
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

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  const sorted = [...values].sort((left, right) => left - right);
  const midpoint = Math.floor(sorted.length / 2);

  if (sorted.length % 2 === 1) {
    return sorted[midpoint] ?? null;
  }

  const left = sorted[midpoint - 1];
  const right = sorted[midpoint];
  if (left === undefined || right === undefined) {
    return null;
  }

  return (left + right) / 2;
}
