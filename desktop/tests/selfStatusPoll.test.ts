import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  Notification: class {
    static isSupported(): boolean {
      return true;
    }
  },
}));

import type { SelfStatusReadback } from "../src/sync/dailyFeatureClient";
import { startSelfStatusPolling } from "../src/main/selfStatusPoll";
import type { Tier2Notifier } from "../src/main/tier2Notifier";

const tier2: SelfStatusReadback = {
  user_id: "usr_demo_001",
  tier: "tier_2",
  caregiver_disclosure: { shared: true, display_name: "Mum" },
  alert_available: false,
};

describe("startSelfStatusPolling", () => {
  it("feeds each polled reading to the notifier", async () => {
    const handleSelfStatus = vi.fn();
    const notifier: Tier2Notifier = { handleSelfStatus };
    let tick: (() => void) | undefined;

    const registration = startSelfStatusPolling({
      fetchSelfStatus: () => Promise.resolve(tier2),
      notifier,
      setIntervalImpl: (handler) => {
        tick = handler;
        return 1 as unknown as ReturnType<typeof setInterval>;
      },
      clearIntervalImpl: vi.fn(),
    });

    expect(tick).toBeDefined();
    tick?.();
    await vi.waitFor(() => expect(handleSelfStatus).toHaveBeenCalledWith(tier2));

    registration.stop();
  });

  it("never throws when the self-status fetch rejects", async () => {
    const handleSelfStatus = vi.fn();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let tick: (() => void) | undefined;

    startSelfStatusPolling({
      fetchSelfStatus: () => Promise.reject(new Error("404")),
      notifier: { handleSelfStatus },
      setIntervalImpl: (handler) => {
        tick = handler;
        return 1 as unknown as ReturnType<typeof setInterval>;
      },
      clearIntervalImpl: vi.fn(),
    });

    expect(() => tick?.()).not.toThrow();
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalled());
    expect(handleSelfStatus).not.toHaveBeenCalled();

    errorSpy.mockRestore();
  });

  it("clears the interval on stop", () => {
    const clearIntervalImpl = vi.fn();
    const registration = startSelfStatusPolling({
      fetchSelfStatus: () => Promise.resolve(tier2),
      notifier: { handleSelfStatus: vi.fn() },
      setIntervalImpl: () => 42 as unknown as ReturnType<typeof setInterval>,
      clearIntervalImpl,
    });

    registration.stop();

    expect(clearIntervalImpl).toHaveBeenCalledWith(42);
  });
});
