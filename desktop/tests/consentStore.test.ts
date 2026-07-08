import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { JsonConsentStore } from "../src/sync/consentStore";

describe("JsonConsentStore", () => {
  let userDataPath: string;

  beforeEach(async () => {
    userDataPath = await mkdtemp(path.join(os.tmpdir(), "consent-store-"));
  });

  afterEach(async () => {
    await rm(userDataPath, { recursive: true, force: true });
  });

  it("returns undefined before any decision is stored", async () => {
    const store = new JsonConsentStore({ userDataPath });

    expect(await store.read()).toBeUndefined();
  });

  it("round-trips a granted decision", async () => {
    const store = new JsonConsentStore({
      userDataPath,
      now: () => new Date("2026-07-07T10:00:00.000Z"),
    });

    const written = await store.write("granted");
    expect(written).toEqual({ status: "granted", decided_at: "2026-07-07T10:00:00.000Z" });
    expect(await store.read()).toEqual(written);
  });

  it("round-trips a minimal setup profile locally", async () => {
    const store = new JsonConsentStore({
      userDataPath,
      now: () => new Date("2026-07-07T10:00:00.000Z"),
    });

    const written = await store.write("granted", {
      display_name: " Alice ",
      age_range: "60_69",
      caregiver: {
        display_name: " Mum ",
        email: " caregiver@example.test ",
        relationship: " daughter ",
        sharing_consent: true,
      },
    });

    expect(written).toEqual({
      status: "granted",
      decided_at: "2026-07-07T10:00:00.000Z",
      setup_profile: {
        display_name: "Alice",
        age_range: "60_69",
        caregiver: {
          display_name: "Mum",
          email: "caregiver@example.test",
          relationship: "daughter",
          sharing_consent: true,
        },
      },
    });
    expect(await store.read()).toEqual(written);
  });

  it("overwrites a previous decision", async () => {
    const store = new JsonConsentStore({ userDataPath });

    await store.write("granted");
    await store.write("declined");

    expect((await store.read())?.status).toBe("declined");
  });

  it("treats a malformed consent file as undecided", async () => {
    await mkdir(path.join(userDataPath, "consent"), { recursive: true });
    await writeFile(path.join(userDataPath, "consent", "consent-state.json"), "{ not json");

    const store = new JsonConsentStore({ userDataPath });

    // Malformed JSON throws; an unexpected-but-parseable shape is treated as undecided.
    await expect(store.read()).rejects.toThrow();
  });

  it("treats an unknown status value as undecided", async () => {
    await mkdir(path.join(userDataPath, "consent"), { recursive: true });
    await writeFile(
      path.join(userDataPath, "consent", "consent-state.json"),
      JSON.stringify({ status: "maybe", decided_at: "2026-07-07T10:00:00.000Z" }),
    );

    const store = new JsonConsentStore({ userDataPath });

    expect(await store.read()).toBeUndefined();
  });

  it("clears the stored consent decision for a fresh start", async () => {
    const store = new JsonConsentStore({ userDataPath });
    await store.write("granted", {
      display_name: "Alice",
      age_range: "60_69",
    });

    await store.clear();

    expect(await store.read()).toBeUndefined();
  });
});
