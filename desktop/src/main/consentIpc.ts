import { ipcMain } from "electron";

import { CONSENT_CHANNELS } from "../shared/ipcChannels";
import { JsonConsentStore } from "../sync/consentStore";

export type ConsentDecisionStatus = "granted" | "declined" | "undecided";

export interface ConsentDecision {
  status: ConsentDecisionStatus;
}

export interface ConsentControllerOptions {
  store: JsonConsentStore;
  /**
   * Starts capture, upload, and self-status polling. The controller guarantees it runs
   * at most once, so calling `grant()` repeatedly (or granting after a granted startup)
   * never double-starts the global input hook.
   */
  startCapturePipeline: () => void;
}

export interface ConsentController {
  /** Reads persisted consent and starts the pipeline if already granted. */
  initialize: () => Promise<ConsentDecision>;
  getStatus: () => Promise<ConsentDecision>;
  grant: () => Promise<ConsentDecision>;
  decline: () => Promise<ConsentDecision>;
}

/**
 * Owns the consent-to-capture decision and the invariant that the capture pipeline
 * never starts without a persisted grant. This is the anti-covert gate: at startup the
 * global input hook stays off until `initialize()` sees a grant, or the user grants
 * explicitly from the consent screen.
 */
export function createConsentController(options: ConsentControllerOptions): ConsentController {
  let pipelineStarted = false;

  const startPipelineOnce = (): void => {
    if (pipelineStarted) {
      return;
    }
    pipelineStarted = true;
    options.startCapturePipeline();
  };

  const readDecision = async (): Promise<ConsentDecision> => {
    const state = await options.store.read();
    return { status: state?.status ?? "undecided" };
  };

  return {
    async initialize(): Promise<ConsentDecision> {
      const decision = await readDecision();
      if (decision.status === "granted") {
        startPipelineOnce();
      }
      return decision;
    },

    getStatus: readDecision,

    async grant(): Promise<ConsentDecision> {
      const state = await options.store.write("granted");
      startPipelineOnce();
      return { status: state.status };
    },

    async decline(): Promise<ConsentDecision> {
      const state = await options.store.write("declined");
      return { status: state.status };
    },
  };
}

export interface ConsentIpcRegistration {
  controller: ConsentController;
}

/** Wires the consent controller to the renderer over IPC. */
export function registerConsentIpc(controller: ConsentController): ConsentIpcRegistration {
  ipcMain.handle(CONSENT_CHANNELS.get, async () => controller.getStatus());
  ipcMain.handle(CONSENT_CHANNELS.grant, async () => controller.grant());
  ipcMain.handle(CONSENT_CHANNELS.decline, async () => controller.decline());
  return { controller };
}
