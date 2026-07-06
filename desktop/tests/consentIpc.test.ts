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

  function controller(startCapturePipeline: () => void) {
    return createConsentController({
      store: new JsonConsentStore({ userDataPath }),
      startCapturePipeline,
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
});
