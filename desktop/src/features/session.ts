import type { CapturedInputEvent } from "./capture";
import type { SessionLinguisticStats } from "./linguistic";

export const DEFAULT_SESSION_IDLE_TIMEOUT_MS = 5 * 60 * 1_000;
export const DEFAULT_PAUSE_THRESHOLD_MS = 2_000;
// Rest between two mouse gestures that starts a new movement episode. Kept much
// shorter than the pause threshold: a brief stop should split a movement without
// being counted as a (deliberately long) keystroke/mouse "pause".
export const DEFAULT_MOVEMENT_EPISODE_GAP_MS = 350;

export interface CurrentSessionStats {
  sessionId: string;
  startedAt: number;
  lastActivityAt: number;
  keystrokeCount: number;
  flightTimeMedianMs: number | null;
  mouseMovementCount: number;
  mouseSpeedMean: number | null;
  mousePauseCount: number;
  clickRatePerMin: number;
  updatedAt: number;
}

export interface SessionFeatureRecord {
  sessionId: string;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  keystrokeCount: number;
  backspaceCount: number;
  pauseCount: number;
  flightTimeSamplesMs: number[];
  holdTimeSamplesMs: number[];
  flightTimeMedianMs: number | null;
  flightTimeIqrMs: number | null;
  holdTimeMedianMs: number | null;
  holdTimeIqrMs: number | null;
  typingSpeedKeysPerMin: number;
  backspaceRatePer100: number;
  pauseRatePer100: number;
  mouseSpeedSamples: number[];
  mouseSpeedMean: number | null;
  mouseSpeedStdDev: number | null;
  mousePauseCount: number;
  mouseMovementCount: number;
  mousePauseDurationSamplesMs: number[];
  mousePauseDurationMeanMs: number | null;
  mousePathEfficiencySamples: number[];
  pathEfficiency: number | null;
  mouseClickCount: number;
  clickRatePerMin: number;
  // Numeric linguistic aggregates attached by the session recorder when the
  // linguistic capture path is active; absent for sessions without typed text.
  linguistic?: SessionLinguisticStats;
}

export interface SessionIngestResult {
  currentSession: CurrentSessionStats;
  closedSession?: SessionFeatureRecord;
}

export interface SessionFeatureTrackerOptions {
  idleTimeoutMs?: number;
  pauseThresholdMs?: number;
  movementEpisodeGapMs?: number;
}

interface OpenSessionState {
  sessionId: string;
  startedAt: number;
  lastActivityAt: number;
  keyDownTimestamps: Map<number, number>;
  lastKeyUpTimestamp: number | undefined;
  keystrokeCount: number;
  backspaceCount: number;
  pauseCount: number;
  flightTimesMs: number[];
  holdTimesMs: number[];
  mouseSpeeds: number[];
  mousePauseCount: number;
  mouseMovementCount: number;
  movementEpisodeActive: boolean;
  mousePauseDurationsMs: number[];
  mousePathEfficiencySamples: number[];
  mouseClickCount: number;
  activeMouseReachPathLength: number;
  lastMouseClickPosition: MousePosition | undefined;
  lastMousePosition: MousePosition | undefined;
}

interface MousePosition {
  x: number;
  y: number;
  timestamp: number;
}

const BACKSPACE_OR_DELETE_KEYCODES = new Set([14, 211]);

export class SessionFeatureTracker {
  private readonly idleTimeoutMs: number;
  private readonly pauseThresholdMs: number;
  private readonly movementEpisodeGapMs: number;
  private currentSession: OpenSessionState | undefined;
  private nextSessionSequence = 1;

  constructor(options: SessionFeatureTrackerOptions = {}) {
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_SESSION_IDLE_TIMEOUT_MS;
    this.pauseThresholdMs = options.pauseThresholdMs ?? DEFAULT_PAUSE_THRESHOLD_MS;
    this.movementEpisodeGapMs = options.movementEpisodeGapMs ?? DEFAULT_MOVEMENT_EPISODE_GAP_MS;
  }

  ingest(event: CapturedInputEvent): SessionIngestResult {
    const closedSession = this.closeExpiredSession(event.timestamp);
    const session = this.currentSession ?? this.openSession(event.timestamp);

    this.applyEvent(session, event);

    return {
      currentSession: this.toCurrentSessionStats(session),
      ...(closedSession ? { closedSession } : {}),
    };
  }

  forceCloseCurrentSession(endedAt?: number): SessionFeatureRecord | undefined {
    if (!this.currentSession) {
      return undefined;
    }

    return this.closeCurrentSession(endedAt ?? this.currentSession.lastActivityAt);
  }

  getCurrentSession(): CurrentSessionStats | undefined {
    return this.currentSession ? this.toCurrentSessionStats(this.currentSession) : undefined;
  }

  private closeExpiredSession(timestamp: number): SessionFeatureRecord | undefined {
    if (!this.currentSession) {
      return undefined;
    }

    if (timestamp - this.currentSession.lastActivityAt < this.idleTimeoutMs) {
      return undefined;
    }

    return this.closeCurrentSession(this.currentSession.lastActivityAt);
  }

  private closeCurrentSession(endedAt: number): SessionFeatureRecord {
    const session = this.currentSession;
    if (!session) {
      throw new Error("Cannot close a missing session.");
    }

    this.currentSession = undefined;
    return toSessionFeatureRecord(session, endedAt);
  }

  private openSession(timestamp: number): OpenSessionState {
    const session: OpenSessionState = {
      sessionId: `session-${this.nextSessionSequence}`,
      startedAt: timestamp,
      lastActivityAt: timestamp,
      keyDownTimestamps: new Map(),
      lastKeyUpTimestamp: undefined,
      keystrokeCount: 0,
      backspaceCount: 0,
      pauseCount: 0,
      flightTimesMs: [],
      holdTimesMs: [],
      mouseSpeeds: [],
      mousePauseCount: 0,
      mouseMovementCount: 0,
      movementEpisodeActive: false,
      mousePauseDurationsMs: [],
      mousePathEfficiencySamples: [],
      mouseClickCount: 0,
      activeMouseReachPathLength: 0,
      lastMouseClickPosition: undefined,
      lastMousePosition: undefined,
    };

    this.nextSessionSequence += 1;
    this.currentSession = session;
    return session;
  }

  private applyEvent(session: OpenSessionState, event: CapturedInputEvent): void {
    if (event.type === "key-down") {
      this.applyKeyDown(session, event);
    } else if (event.type === "key-up") {
      applyKeyUp(session, event);
    } else if (hasMouseCoordinates(event)) {
      this.applyMouseCoordinateEvent(session, event);
    }

    session.lastActivityAt = Math.max(session.lastActivityAt, event.timestamp);
  }

  private applyKeyDown(
    session: OpenSessionState,
    event: Extract<CapturedInputEvent, { type: "key-down" }>,
  ): void {
    session.keystrokeCount += 1;
    session.keyDownTimestamps.set(event.keycode, event.timestamp);

    if (BACKSPACE_OR_DELETE_KEYCODES.has(event.keycode)) {
      session.backspaceCount += 1;
    }

    if (session.lastKeyUpTimestamp !== undefined && event.timestamp >= session.lastKeyUpTimestamp) {
      const flightTimeMs = event.timestamp - session.lastKeyUpTimestamp;
      session.flightTimesMs.push(flightTimeMs);

      if (flightTimeMs > this.pauseThresholdMs) {
        session.pauseCount += 1;
      }
    }
  }

  private applyMouseCoordinateEvent(session: OpenSessionState, event: MouseCoordinateEvent): void {
    const previous = session.lastMousePosition;
    if (previous) {
      const elapsedMs = event.timestamp - previous.timestamp;
      const distance = distanceBetween(previous, event);

      if (elapsedMs > this.pauseThresholdMs) {
        session.mousePauseCount += 1;
        session.mousePauseDurationsMs.push(elapsedMs);
      }

      // A rest longer than the (shorter) episode gap ends the current movement
      // episode so the next motion starts a fresh one. Separate from the pause
      // threshold above, which stays deliberately long for pause counting.
      if (elapsedMs > this.movementEpisodeGapMs) {
        session.movementEpisodeActive = false;
      }

      if (distance > 0) {
        // Count discrete movement episodes (gesture-level, matching Seelye's
        // "number of moves"), not raw hardware samples: a continuous sweep is
        // one episode; a new one is only counted after the mouse has rested.
        if (!session.movementEpisodeActive) {
          session.mouseMovementCount += 1;
          session.movementEpisodeActive = true;
        }

        if (elapsedMs > 0) {
          session.mouseSpeeds.push(distance / (elapsedMs / 1_000));
        }
      }

      if (session.lastMouseClickPosition) {
        session.activeMouseReachPathLength += distance;
      }
    }

    if (event.type === "mouse-down") {
      applyMouseDown(session, event);
    }

    session.lastMousePosition = {
      x: event.x,
      y: event.y,
      timestamp: event.timestamp,
    };
  }

  private toCurrentSessionStats(session: OpenSessionState): CurrentSessionStats {
    return {
      sessionId: session.sessionId,
      startedAt: session.startedAt,
      lastActivityAt: session.lastActivityAt,
      keystrokeCount: session.keystrokeCount,
      flightTimeMedianMs: median(session.flightTimesMs),
      mouseMovementCount: session.mouseMovementCount,
      mouseSpeedMean: mean(session.mouseSpeeds),
      mousePauseCount: session.mousePauseCount,
      clickRatePerMin: clickRatePerMin(
        session.mouseClickCount,
        session.startedAt,
        session.lastActivityAt,
      ),
      updatedAt: session.lastActivityAt,
    };
  }
}

type MouseCoordinateEvent = Extract<
  CapturedInputEvent,
  { type: "mouse-move" | "mouse-down" | "mouse-up" }
>;

function applyKeyUp(
  session: OpenSessionState,
  event: Extract<CapturedInputEvent, { type: "key-up" }>,
): void {
  const keyDownTimestamp = session.keyDownTimestamps.get(event.keycode);

  if (keyDownTimestamp !== undefined && event.timestamp >= keyDownTimestamp) {
    session.holdTimesMs.push(event.timestamp - keyDownTimestamp);
  }

  session.keyDownTimestamps.delete(event.keycode);
  session.lastKeyUpTimestamp = event.timestamp;
}

function applyMouseDown(
  session: OpenSessionState,
  event: Extract<CapturedInputEvent, { type: "mouse-down" }>,
): void {
  session.mouseClickCount += 1;

  if (session.lastMouseClickPosition && session.activeMouseReachPathLength > 0) {
    const straightLineDistance = distanceBetween(session.lastMouseClickPosition, event);
    session.mousePathEfficiencySamples.push(
      clamp(straightLineDistance / session.activeMouseReachPathLength, 0, 1),
    );
  }

  session.lastMouseClickPosition = {
    x: event.x,
    y: event.y,
    timestamp: event.timestamp,
  };
  session.activeMouseReachPathLength = 0;
}

function toSessionFeatureRecord(
  session: OpenSessionState,
  requestedEndedAt: number,
): SessionFeatureRecord {
  const endedAt = Math.max(requestedEndedAt, session.lastActivityAt, session.startedAt);
  const durationMs = endedAt - session.startedAt;

  return {
    sessionId: session.sessionId,
    startedAt: session.startedAt,
    endedAt,
    durationMs,
    keystrokeCount: session.keystrokeCount,
    backspaceCount: session.backspaceCount,
    pauseCount: session.pauseCount,
    flightTimeSamplesMs: sortAscending(session.flightTimesMs),
    holdTimeSamplesMs: sortAscending(session.holdTimesMs),
    flightTimeMedianMs: median(session.flightTimesMs),
    flightTimeIqrMs: iqr(session.flightTimesMs),
    holdTimeMedianMs: median(session.holdTimesMs),
    holdTimeIqrMs: iqr(session.holdTimesMs),
    typingSpeedKeysPerMin: durationMs > 0 ? session.keystrokeCount / (durationMs / 60_000) : 0,
    backspaceRatePer100: per100(session.backspaceCount, session.keystrokeCount),
    pauseRatePer100: per100(session.pauseCount, session.keystrokeCount),
    mouseSpeedSamples: sortAscending(session.mouseSpeeds),
    mouseSpeedMean: mean(session.mouseSpeeds),
    mouseSpeedStdDev: stddev(session.mouseSpeeds),
    mousePauseCount: session.mousePauseCount,
    mouseMovementCount: session.mouseMovementCount,
    mousePauseDurationSamplesMs: sortAscending(session.mousePauseDurationsMs),
    mousePauseDurationMeanMs: mean(session.mousePauseDurationsMs),
    mousePathEfficiencySamples: sortAscending(session.mousePathEfficiencySamples),
    pathEfficiency: mean(session.mousePathEfficiencySamples),
    mouseClickCount: session.mouseClickCount,
    clickRatePerMin: durationMs > 0 ? session.mouseClickCount / (durationMs / 60_000) : 0,
  };
}

function hasMouseCoordinates(event: CapturedInputEvent): event is MouseCoordinateEvent {
  return "x" in event && "y" in event;
}

function distanceBetween(left: MousePosition, right: MousePosition): number {
  return Math.hypot(right.x - left.x, right.y - left.y);
}

function clickRatePerMin(clickCount: number, startedAt: number, lastActivityAt: number): number {
  const durationMs = Math.max(0, lastActivityAt - startedAt);
  return durationMs > 0 ? clickCount / (durationMs / 60_000) : 0;
}

function per100(count: number, total: number): number {
  return total > 0 ? (count / total) * 100 : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function mean(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function variance(values: number[]): number | null {
  const valueMean = mean(values);
  if (valueMean === null) {
    return null;
  }

  return values.reduce((sum, value) => sum + (value - valueMean) ** 2, 0) / values.length;
}

function stddev(values: number[]): number | null {
  const valueVariance = variance(values);
  return valueVariance === null ? null : Math.sqrt(valueVariance);
}

function iqr(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  if (values.length === 1) {
    return 0;
  }

  const sorted = sortAscending(values);
  const midpoint = Math.floor(sorted.length / 2);
  const lower = sorted.slice(0, midpoint);
  const upper = sorted.length % 2 === 0 ? sorted.slice(midpoint) : sorted.slice(midpoint + 1);
  const lowerMedian = median(lower);
  const upperMedian = median(upper);

  if (lowerMedian === null || upperMedian === null) {
    return null;
  }

  return upperMedian - lowerMedian;
}

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }

  const sorted = sortAscending(values);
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

function sortAscending(values: number[]): number[] {
  return [...values].sort((left, right) => left - right);
}
