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
  stop: () => void;
}

export function createSessionFeatureRecorder(
  capture: InputCapture,
  sink: ClosedSessionSink,
  options: SessionFeatureTrackerOptions = {},
): SessionFeatureRecorder {
  const tracker = new SessionFeatureTracker(options);
  const unsubscribe = capture.subscribe((event) => {
    const result = tracker.ingest(event);
    if (result.closedSession) {
      void Promise.resolve(sink.appendClosedSession(result.closedSession)).catch(() => {
        console.error("Closed session aggregate persistence failed.");
      });
    }
  });

  return {
    stop: unsubscribe,
  };
}
