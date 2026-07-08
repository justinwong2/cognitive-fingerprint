import { ipcMain } from "electron";

import { CONSENT_CHANNELS } from "../shared/ipcChannels";
import { JsonConsentStore, type ConsentSetupProfile } from "../sync/consentStore";
import type { InviteCaregiverResponse } from "../sync/dailyFeatureClient";

export type ConsentDecisionStatus = "granted" | "declined" | "undecided";

export interface ConsentDecision {
  status: ConsentDecisionStatus;
  setup_profile?: ConsentSetupProfile;
  caregiver_invite?: CaregiverInviteDecision;
}

export interface CaregiverInviteDecision {
  attempted: boolean;
  accepted: boolean;
  magic_link_url?: string;
  error?: string;
}

export interface ApplicationResetDecision {
  reset: true;
  status: "undecided";
}

export interface ConsentControllerOptions {
  store: JsonConsentStore;
  /**
   * Starts capture, upload, and self-status polling. The controller guarantees it runs
   * at most once, so calling `grant()` repeatedly (or granting after a granted startup)
   * never double-starts the global input hook.
   */
  startCapturePipeline: () => void;
  stopCapturePipeline?: () => void;
  clearLocalApplicationData?: () => Promise<void> | void;
  inviteCaregiver?: (setupProfile: ConsentSetupProfile) => Promise<InviteCaregiverResponse>;
}

export interface ConsentController {
  /** Reads persisted consent and starts the pipeline if already granted. */
  initialize: () => Promise<ConsentDecision>;
  getStatus: () => Promise<ConsentDecision>;
  grant: (setupProfile?: ConsentSetupProfile) => Promise<ConsentDecision>;
  decline: () => Promise<ConsentDecision>;
  sendCaregiverInvite: () => Promise<CaregiverInviteDecision>;
  resetApplication: () => Promise<ApplicationResetDecision>;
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
    return {
      status: state?.status ?? "undecided",
      ...(state?.setup_profile ? { setup_profile: state.setup_profile } : {}),
    };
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

    async grant(setupProfile?: ConsentSetupProfile): Promise<ConsentDecision> {
      const state = await options.store.write("granted", setupProfile);
      startPipelineOnce();
      const caregiverInvite = await maybeInviteCaregiver(options, state.setup_profile);
      return {
        status: state.status,
        ...(state.setup_profile ? { setup_profile: state.setup_profile } : {}),
        ...(caregiverInvite ? { caregiver_invite: caregiverInvite } : {}),
      };
    },

    async decline(): Promise<ConsentDecision> {
      const state = await options.store.write("declined");
      return { status: state.status };
    },

    async sendCaregiverInvite(): Promise<CaregiverInviteDecision> {
      const state = await options.store.read();
      if (state?.status !== "granted") {
        return {
          attempted: false,
          accepted: false,
          error: "Monitoring must be turned on before sending a caregiver invite.",
        };
      }

      const caregiverInvite = await maybeInviteCaregiver(options, state.setup_profile);
      return (
        caregiverInvite ?? {
          attempted: false,
          accepted: false,
          error: "No caregiver with sharing consent is saved for this device.",
        }
      );
    },

    async resetApplication(): Promise<ApplicationResetDecision> {
      options.stopCapturePipeline?.();
      pipelineStarted = false;
      await options.store.clear();
      await Promise.resolve(options.clearLocalApplicationData?.());
      return { reset: true, status: "undecided" };
    },
  };
}

async function maybeInviteCaregiver(
  options: ConsentControllerOptions,
  setupProfile: ConsentSetupProfile | undefined,
): Promise<CaregiverInviteDecision | undefined> {
  const caregiver = setupProfile?.caregiver;
  if (!setupProfile || !caregiver || !options.inviteCaregiver) {
    return undefined;
  }

  try {
    const response = await options.inviteCaregiver(setupProfile);
    return {
      attempted: true,
      accepted: response.accepted,
      magic_link_url: response.magic_link_url,
    };
  } catch (error) {
    return {
      attempted: true,
      accepted: false,
      error: error instanceof Error ? error.message : "Caregiver invite failed.",
    };
  }
}

export interface ConsentIpcRegistration {
  controller: ConsentController;
}

/** Wires the consent controller to the renderer over IPC. */
export function registerConsentIpc(controller: ConsentController): ConsentIpcRegistration {
  ipcMain.handle(CONSENT_CHANNELS.get, async () => controller.getStatus());
  ipcMain.handle(CONSENT_CHANNELS.grant, async (_event, setupProfile?: ConsentSetupProfile) =>
    controller.grant(setupProfile),
  );
  ipcMain.handle(CONSENT_CHANNELS.decline, async () => controller.decline());
  ipcMain.handle(CONSENT_CHANNELS.sendCaregiverInvite, async () =>
    controller.sendCaregiverInvite(),
  );
  ipcMain.handle(CONSENT_CHANNELS.resetApplication, async () => controller.resetApplication());
  return { controller };
}
