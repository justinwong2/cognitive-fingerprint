import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
}));

import { createConsentController } from "../src/main/consentIpc";
import { JsonConsentStore } from "../src/sync/consentStore";

describe("createConsentController", () => {
  let userDataPath: string;

  beforeEach(async () => {
    userDataPath = await mkdtemp(path.join(os.tmpdir(), "consent-ipc-"));
  });

  afterEach(async () => {
    await rm(userDataPath, { recursive: true, force: true });
  });

  function controller(
    startCapturePipeline: () => void,
    inviteCaregiver?: Parameters<typeof createConsentController>[0]["inviteCaregiver"],
    options: Partial<Parameters<typeof createConsentController>[0]> = {},
  ) {
    return createConsentController({
      store: new JsonConsentStore({ userDataPath }),
      startCapturePipeline,
      inviteCaregiver,
      ...options,
    });
  }

  it("does NOT start the pipeline when consent is undecided", async () => {
    const start = vi.fn();
    const decision = await controller(start).initialize();

    expect(decision.status).toBe("undecided");
    expect(start).not.toHaveBeenCalled();
  });

  it("starts the pipeline on init when consent was already granted", async () => {
    await new JsonConsentStore({ userDataPath }).write("granted");
    const start = vi.fn();

    const decision = await controller(start).initialize();

    expect(decision.status).toBe("granted");
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("does NOT start the pipeline on init when consent was declined", async () => {
    await new JsonConsentStore({ userDataPath }).write("declined");
    const start = vi.fn();

    const decision = await controller(start).initialize();

    expect(decision.status).toBe("declined");
    expect(start).not.toHaveBeenCalled();
  });

  it("starts the pipeline exactly once across init + repeated grants", async () => {
    const start = vi.fn();
    const consent = controller(start);

    await consent.grant();
    await consent.grant();
    await consent.initialize();

    expect(start).toHaveBeenCalledTimes(1);
  });

  it("persists a decline without starting the pipeline", async () => {
    const start = vi.fn();

    const decision = await controller(start).decline();

    expect(decision.status).toBe("declined");
    expect(start).not.toHaveBeenCalled();
    expect((await new JsonConsentStore({ userDataPath }).read())?.status).toBe("declined");
  });

  it("sends a caregiver invite when caregiver sharing consent is included", async () => {
    const start = vi.fn();
    const inviteCaregiver = vi.fn().mockResolvedValue({
      user_id: "usr_demo_001",
      magic_link_url: "http://localhost:8000/caregiver/token",
      accepted: true,
    });
    const consent = controller(start, inviteCaregiver);

    const decision = await consent.grant({
      display_name: "Alice",
      age_range: "60_69",
      caregiver: {
        display_name: "Mum",
        email: "caregiver@example.test",
        sharing_consent: true,
      },
    });

    expect(inviteCaregiver).toHaveBeenCalledWith({
      display_name: "Alice",
      age_range: "60_69",
      caregiver: {
        display_name: "Mum",
        email: "caregiver@example.test",
        sharing_consent: true,
      },
    });
    expect(decision.caregiver_invite).toEqual({
      attempted: true,
      accepted: true,
      magic_link_url: "http://localhost:8000/caregiver/token",
    });
  });

  it("resends a caregiver invite from persisted sharing consent", async () => {
    const start = vi.fn();
    const inviteCaregiver = vi.fn().mockResolvedValue({
      user_id: "usr_demo_001",
      magic_link_url: "http://localhost:8000/caregiver/token",
      accepted: true,
    });
    await new JsonConsentStore({ userDataPath }).write("granted", {
      display_name: "Alice",
      age_range: "60_69",
      caregiver: {
        display_name: "Mum",
        email: "caregiver@example.test",
        sharing_consent: true,
      },
    });
    const consent = controller(start, inviteCaregiver);

    const decision = await consent.sendCaregiverInvite();

    expect(inviteCaregiver).toHaveBeenCalledWith({
      display_name: "Alice",
      age_range: "60_69",
      caregiver: {
        display_name: "Mum",
        email: "caregiver@example.test",
        sharing_consent: true,
      },
    });
    expect(decision).toEqual({
      attempted: true,
      accepted: true,
      magic_link_url: "http://localhost:8000/caregiver/token",
    });
  });

  it("does not send a caregiver invite without stored sharing consent", async () => {
    const start = vi.fn();
    const inviteCaregiver = vi.fn();
    await new JsonConsentStore({ userDataPath }).write("granted", {
      display_name: "Alice",
      age_range: "60_69",
    });
    const consent = controller(start, inviteCaregiver);

    const decision = await consent.sendCaregiverInvite();

    expect(inviteCaregiver).not.toHaveBeenCalled();
    expect(decision).toEqual({
      attempted: false,
      accepted: false,
      error: "No caregiver with sharing consent is saved for this device.",
    });
  });

  it("resets consent, stops capture, and clears local application data", async () => {
    const start = vi.fn();
    const stopCapturePipeline = vi.fn();
    const clearLocalApplicationData = vi.fn();
    const consent = controller(start, undefined, {
      stopCapturePipeline,
      clearLocalApplicationData,
    });
    await consent.grant({
      display_name: "Alice",
      age_range: "60_69",
    });

    const reset = await consent.resetApplication();

    expect(reset).toEqual({ reset: true, status: "undecided" });
    expect(stopCapturePipeline).toHaveBeenCalledTimes(1);
    expect(clearLocalApplicationData).toHaveBeenCalledTimes(1);
    expect(await new JsonConsentStore({ userDataPath }).read()).toBeUndefined();
    expect((await consent.initialize()).status).toBe("undecided");
    expect(start).toHaveBeenCalledTimes(1);
  });
});
