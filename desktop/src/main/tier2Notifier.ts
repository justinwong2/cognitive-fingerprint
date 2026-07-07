import type { SelfStatusReadback } from "../sync/dailyFeatureClient";

/**
 * Gentle, non-diagnostic desktop notification for the user's own Tier 2 signal.
 *
 * This is the user-facing half of the Milestone 5 Tier 2 flow: when a sustained,
 * multi-signal change is detected, the person on the machine is told directly and
 * calmly. Copy deliberately avoids clinical/diagnostic language and, when a
 * caregiver has been notified, discloses it ("we've also shared this with [name]")
 * so nothing about the user happens behind their back.
 */

export interface DesktopNotification {
  title: string;
  body: string;
}

/**
 * Build the notification payload for a self-status readback, or ``null`` when no
 * notification should be shown (any tier below Tier 2).
 */
export function buildTier2Notification(status: SelfStatusReadback): DesktopNotification | null {
  if (status.tier !== "tier_2") {
    return null;
  }

  const lines = [
    "We've noticed a sustained change across a few of your everyday signals.",
    "This isn't a diagnosis — it's just a prompt to check in with yourself, and maybe someone you trust.",
  ];

  const { shared, display_name } = status.caregiver_disclosure;
  if (shared && display_name) {
    lines.push(`We've also shared this with ${display_name}, as you asked us to.`);
  }

  return {
    title: "A gentle check-in",
    body: lines.join(" "),
  };
}

export interface Tier2NotifierOptions {
  /** Shows a prepared notification on the OS. Injected so the logic stays testable. */
  show: (notification: DesktopNotification) => void;
}

export interface Tier2Notifier {
  /** Feed a fresh self-status reading; shows a notification at most once per episode. */
  handleSelfStatus: (status: SelfStatusReadback) => void;
}

/**
 * Stateful controller that de-duplicates notifications so one Tier 2 episode
 * produces at most one "check-in" and at most one "we've shared this" disclosure,
 * resetting once the user drops back below Tier 2.
 */
export function createTier2Notifier(options: Tier2NotifierOptions): Tier2Notifier {
  let notifiedTier2 = false;
  let notifiedShared = false;

  return {
    handleSelfStatus(status: SelfStatusReadback): void {
      if (status.tier !== "tier_2") {
        // Recovery (or calibrating): clear state so a future episode notifies again.
        notifiedTier2 = false;
        notifiedShared = false;
        return;
      }

      const shared = status.caregiver_disclosure.shared;

      if (!notifiedTier2) {
        const notification = buildTier2Notification(status);
        if (notification) {
          options.show(notification);
          notifiedTier2 = true;
          notifiedShared = shared;
        }
        return;
      }

      // Already notified about the episode, but sharing may have happened after the
      // first notification (the caregiver email is sent asynchronously). Disclose it
      // once, so the user is always told when something was shared on their behalf.
      if (!notifiedShared && shared) {
        const notification = buildTier2Notification(status);
        if (notification) {
          options.show(notification);
          notifiedShared = true;
        }
      }
    },
  };
}
