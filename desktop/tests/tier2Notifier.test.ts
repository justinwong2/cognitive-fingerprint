import { describe, expect, it, vi } from "vitest";

import type { SelfStatusReadback } from "../src/sync/dailyFeatureClient";
import {
  buildTier2Notification,
  createTier2Notifier,
  type DesktopNotification,
} from "../src/main/tier2Notifier";

function status(
  tier: SelfStatusReadback["tier"],
  disclosure: SelfStatusReadback["caregiver_disclosure"] = { shared: false, display_name: null },
): SelfStatusReadback {
  return {
    user_id: "usr_demo_001",
    tier,
    caregiver_disclosure: disclosure,
    alert_available: false,
  };
}

describe("buildTier2Notification", () => {
  it("returns null below Tier 2", () => {
    expect(buildTier2Notification(status("tier_0"))).toBeNull();
    expect(buildTier2Notification(status("tier_1"))).toBeNull();
  });

  it("uses gentle, non-diagnostic copy at Tier 2", () => {
    const notification = buildTier2Notification(status("tier_2"));

    expect(notification).not.toBeNull();
    expect(notification?.body).toContain("isn't a diagnosis");
    expect(notification?.body).not.toContain("caregiver");
  });

  it("discloses the caregiver by name when sharing has happened", () => {
    const notification = buildTier2Notification(
      status("tier_2", { shared: true, display_name: "Mum" }),
    );

    expect(notification?.body).toContain("We've also shared this with Mum");
  });

  it("omits the disclosure line when nothing was shared", () => {
    const notification = buildTier2Notification(
      status("tier_2", { shared: false, display_name: null }),
    );

    expect(notification?.body).not.toContain("shared this with");
  });
});

describe("createTier2Notifier", () => {
  it("notifies once per sustained Tier 2 episode", () => {
    const show = vi.fn();
    const notifier = createTier2Notifier({ show });

    notifier.handleSelfStatus(status("tier_2"));
    notifier.handleSelfStatus(status("tier_2"));
    notifier.handleSelfStatus(status("tier_2"));

    expect(show).toHaveBeenCalledTimes(1);
  });

  it("does not notify below Tier 2", () => {
    const show = vi.fn();
    const notifier = createTier2Notifier({ show });

    notifier.handleSelfStatus(status("tier_0"));
    notifier.handleSelfStatus(status("tier_1"));

    expect(show).not.toHaveBeenCalled();
  });

  it("discloses once when sharing happens after the first notification", () => {
    const show = vi.fn<(notification: DesktopNotification) => void>();
    const notifier = createTier2Notifier({ show });

    notifier.handleSelfStatus(status("tier_2", { shared: false, display_name: null }));
    notifier.handleSelfStatus(status("tier_2", { shared: true, display_name: "Mum" }));
    notifier.handleSelfStatus(status("tier_2", { shared: true, display_name: "Mum" }));

    expect(show).toHaveBeenCalledTimes(2);
    expect(show.mock.calls[1]?.[0].body).toContain("Mum");
  });

  it("re-arms after recovery so a new episode notifies again", () => {
    const show = vi.fn();
    const notifier = createTier2Notifier({ show });

    notifier.handleSelfStatus(status("tier_2"));
    notifier.handleSelfStatus(status("tier_0"));
    notifier.handleSelfStatus(status("tier_2"));

    expect(show).toHaveBeenCalledTimes(2);
  });
});
