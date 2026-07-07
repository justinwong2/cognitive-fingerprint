import { Notification } from "electron";

import type { SelfStatusReadback } from "../sync/dailyFeatureClient";
import { createTier2Notifier, type DesktopNotification, type Tier2Notifier } from "./tier2Notifier";

export const DEFAULT_SELF_STATUS_POLL_INTERVAL_MS = 15 * 60 * 1_000;

/**
 * Build a {@link Tier2Notifier} that renders through the OS via Electron's
 * Notification API, no-opping where notifications are unsupported.
 */
export function createElectronTier2Notifier(): Tier2Notifier {
  return createTier2Notifier({
    show(notification: DesktopNotification): void {
      if (!Notification.isSupported()) {
        return;
      }
      new Notification({ title: notification.title, body: notification.body }).show();
    },
  });
}

export interface SelfStatusPollRegistration {
  stop: () => void;
}

export interface SelfStatusPollOptions {
  fetchSelfStatus: () => Promise<SelfStatusReadback>;
  notifier: Tier2Notifier;
  intervalMs?: number;
  setIntervalImpl?: (handler: () => void, timeout: number) => ReturnType<typeof setInterval>;
  clearIntervalImpl?: (timer: ReturnType<typeof setInterval>) => void;
}

/**
 * Poll the API self-status endpoint and feed each reading to the Tier 2 notifier.
 *
 * The notifier de-duplicates, so polling on a fixed interval is safe: a sustained
 * Tier 2 episode still produces at most one gentle desktop notification.
 */
export function startSelfStatusPolling(options: SelfStatusPollOptions): SelfStatusPollRegistration {
  const intervalMs = options.intervalMs ?? DEFAULT_SELF_STATUS_POLL_INTERVAL_MS;
  const setIntervalImpl = options.setIntervalImpl ?? setInterval;
  const clearIntervalImpl = options.clearIntervalImpl ?? clearInterval;

  const poll = (): void => {
    void options
      .fetchSelfStatus()
      .then((status) => {
        options.notifier.handleSelfStatus(status);
      })
      .catch(() => {
        // A missing history (404) or an unreachable API must never crash the main
        // process; the next tick retries.
        console.error("Self-status poll failed.");
      });
  };

  const timer = setIntervalImpl(poll, intervalMs);
  if (hasUnref(timer)) {
    timer.unref();
  }

  return {
    stop(): void {
      clearIntervalImpl(timer);
    },
  };
}

function hasUnref(
  timer: ReturnType<typeof setInterval>,
): timer is ReturnType<typeof setInterval> & { unref: () => void } {
  return (
    typeof timer === "object" &&
    timer !== null &&
    "unref" in timer &&
    typeof timer.unref === "function"
  );
}
