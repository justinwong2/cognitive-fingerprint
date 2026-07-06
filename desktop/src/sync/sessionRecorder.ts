import type { InputCapture } from "../features/capture";
import {
  SessionFeatureTracker,
  type SessionFeatureRecord,
  type SessionFeatureTrackerOptions,
} from "../features/session";

export interface ClosedSessionSink {
  appendClosedSession: (session: SessionFeatureRecord) => Promise<void> | void;
}

export interface SessionFeatureRecorder {
  forceCloseCurrentSession: (endedAt?: number) => Promise<SessionFeatureRecord | undefined>;
  stop: () => void;
}

export function createSessionFeatureRecorder(
  capture: InputCapture,
  sink: ClosedSessionSink,
  options: SessionFeatureTrackerOptions = {},
): SessionFeatureRecorder {
  const tracker = new SessionFeatureTracker(options);
  const persistClosedSession = async (
    session: SessionFeatureRecord,
  ): Promise<SessionFeatureRecord> => {
    await Promise.resolve(sink.appendClosedSession(session));
    return session;
  };
  const unsubscribe = capture.subscribe((event) => {
    const result = tracker.ingest(event);
    if (result.closedSession) {
      void persistClosedSession(result.closedSession).catch(() => {
        console.error("Closed session aggregate persistence failed.");
      });
    }
  });

  return {
    async forceCloseCurrentSession(endedAt?: number): Promise<SessionFeatureRecord | undefined> {
      const closedSession = tracker.forceCloseCurrentSession(endedAt);
      return closedSession ? persistClosedSession(closedSession) : undefined;
    },
    stop: unsubscribe,
  };
}
