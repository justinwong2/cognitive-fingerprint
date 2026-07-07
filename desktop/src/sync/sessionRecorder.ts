import type { InputCapture } from "../features/capture";
import type { LinguisticSessionTracker, SessionLinguisticStats } from "../features/linguistic";
import {
  SessionFeatureTracker,
  type SessionFeatureRecord,
  type SessionFeatureTrackerOptions,
} from "../features/session";

export interface ClosedSessionSink {
  appendClosedSession: (session: SessionFeatureRecord) => Promise<void> | void;
}

export interface SessionFeatureRecorderOptions extends SessionFeatureTrackerOptions {
  // Optional text-buffering capture path; its per-session numeric aggregates
  // are attached to closed sessions so the daily rollup can populate the
  // linguistic feature group.
  linguisticTracker?: LinguisticSessionTracker;
}

export interface SessionFeatureRecorder {
  forceCloseCurrentSession: (endedAt?: number) => Promise<SessionFeatureRecord | undefined>;
  stop: () => void;
}

export function createSessionFeatureRecorder(
  capture: InputCapture,
  sink: ClosedSessionSink,
  options: SessionFeatureRecorderOptions = {},
): SessionFeatureRecorder {
  const { linguisticTracker, ...trackerOptions } = options;
  const tracker = new SessionFeatureTracker(trackerOptions);
  const persistClosedSession = async (
    session: SessionFeatureRecord,
  ): Promise<SessionFeatureRecord> => {
    await Promise.resolve(sink.appendClosedSession(session));
    return session;
  };
  const withLinguisticStats = (
    session: SessionFeatureRecord,
    linguistic: SessionLinguisticStats | undefined,
  ): SessionFeatureRecord => (linguistic ? { ...session, linguistic } : session);
  const unsubscribe = capture.subscribe((event) => {
    const result = tracker.ingest(event);
    if (result.closedSession) {
      // The linguistic session must close before this event reaches the
      // linguistic tracker: the event that expired the idle timeout belongs
      // to the next session.
      const closedSession = withLinguisticStats(
        result.closedSession,
        linguisticTracker?.closeSession(),
      );
      void persistClosedSession(closedSession).catch(() => {
        console.error("Closed session aggregate persistence failed.");
      });
    }
    linguisticTracker?.ingest(event);
  });

  return {
    async forceCloseCurrentSession(endedAt?: number): Promise<SessionFeatureRecord | undefined> {
      const closedSession = tracker.forceCloseCurrentSession(endedAt);
      if (!closedSession) {
        return undefined;
      }

      return persistClosedSession(
        withLinguisticStats(closedSession, linguisticTracker?.closeSession()),
      );
    },
    stop: unsubscribe,
  };
}
