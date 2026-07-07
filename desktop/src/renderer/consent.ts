import type { CaregiverInviteDecision, ConsentDecision } from "../main/consentIpc";
import type { AgeRange, ConsentSetupProfile } from "../sync/consentStore";
import logoUrl from "./assets/logo.png";

/**
 * First-run consent screen, addressed to the monitored person. This is the anti-covert
 * gate: it states, in plain language, what runs, what stays on the device, what leaves,
 * who can see it, and that the person stays in control — before any capture starts.
 */

export interface ConsentBridge {
  getStatus: () => Promise<ConsentDecision>;
  grant: (setupProfile?: ConsentSetupProfile) => Promise<ConsentDecision>;
  decline: () => Promise<ConsentDecision>;
  sendCaregiverInvite: () => Promise<CaregiverInviteDecision>;
}

// The five things the person must understand, per docs/DATA_GOVERNANCE.md
// ("Consent And Caregiver Access"). Plain-language and non-diagnostic.
const CONSENT_POINTS: readonly string[] = [
  "This app runs quietly in the background on this device.",
  "What you actually type and where you click stay on this device — they are never sent anywhere.",
  "Only anonymous numbers about your rhythm and steadiness are uploaded — never your words.",
  "If you choose to add someone you trust, they may receive an alert if a sustained change shows up.",
  "You are always in control: you can see who has access and turn this off at any time.",
];

export function renderConsentMarkup(): string {
  return `
    <main class="app-shell">
      <section class="consent-screen" aria-labelledby="consent-title">
        <div class="consent-hero">
          <img class="brand-mark brand-mark-hero" src="${logoUrl}" alt="" />
          <div>
            <p class="eyebrow">Cognitive Fingerprint setup</p>
            <h1 id="consent-title">Set up a private steadiness baseline</h1>
          </div>
        </div>
        <p class="consent-lead">
          This tool looks for gentle, sustained changes in everyday computer-use patterns.
          It is not a diagnosis. Before monitoring starts, confirm the essentials below.
        </p>
        <form data-consent-form>
          <div class="consent-panel">
            <p class="consent-panel-title">About you</p>
            <label class="field-label">
              Display name
              <input
                name="displayName"
                type="text"
                maxlength="80"
                autocomplete="given-name"
                placeholder="e.g. Alex"
                required
              />
            </label>
            <label class="field-label">
              Age range
              <select name="ageRange" required>
                <option value="">Select an age range</option>
                <option value="under_50">Under 50</option>
                <option value="50_59">50-59</option>
                <option value="60_69">60-69</option>
                <option value="70_79">70-79</option>
                <option value="80_plus">80+</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </label>
          </div>

          <div class="consent-panel">
            <p class="consent-panel-title">Optional caregiver access</p>
            <p class="field-help">
              Add this only when you want someone you trust to receive a read-only magic
              link and high-confidence alerts.
            </p>
            <div class="caregiver-grid">
              <label class="field-label">
                Caregiver name
                <input
                  name="caregiverName"
                  type="text"
                  maxlength="80"
                  autocomplete="name"
                  placeholder="e.g. Mum"
                />
              </label>
              <label class="field-label">
                Caregiver email
                <input
                  name="caregiverEmail"
                  type="email"
                  maxlength="120"
                  autocomplete="email"
                  placeholder="name@example.com"
                />
              </label>
            </div>
            <label class="field-label">
              Relationship <span class="optional-label">optional</span>
              <input
                name="caregiverRelationship"
                type="text"
                maxlength="40"
                placeholder="e.g. daughter, friend, care partner"
              />
            </label>
            <label class="checkbox-row">
              <input name="caregiverSharingConsent" type="checkbox" />
              <span>I want this person to receive read-only access and high-confidence alerts.</span>
            </label>
          </div>

          <div class="consent-panel">
            <p class="consent-panel-title">What you are agreeing to</p>
            <ul class="consent-points">
              ${CONSENT_POINTS.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}
            </ul>
            <label class="checkbox-row">
              <input name="monitoringConsent" type="checkbox" required />
              <span>I understand this is not a diagnosis and agree to turn on quiet monitoring.</span>
            </label>
          </div>

          <div class="consent-actions">
            <button class="primary-action" type="submit" data-consent-grant>
              Turn on quiet monitoring
            </button>
            <button class="secondary-action" type="button" data-consent-decline>
              Not now
            </button>
          </div>
          <p class="consent-status" data-consent-status></p>
        </form>
      </section>
    </main>
  `;
}

export function renderConsentDeclinedMarkup(): string {
  return `
    <main class="app-shell">
      <section class="consent-screen" aria-labelledby="consent-declined-title">
        <div class="consent-hero">
          <img class="brand-mark brand-mark-hero" src="${logoUrl}" alt="" />
          <div>
            <p class="eyebrow">Nothing is being monitored</p>
            <h1 id="consent-declined-title">You're in control</h1>
          </div>
        </div>
        <p class="consent-lead">
          Quiet monitoring is off, and nothing is being captured or uploaded. You can turn
          it on whenever you're ready.
        </p>
        <div class="consent-actions">
          <button class="primary-action" type="button" data-consent-grant>
            Turn on quiet monitoring
          </button>
        </div>
        <p class="consent-status" data-consent-status></p>
      </section>
    </main>
  `;
}

/**
 * Renders the consent gate and wires its buttons. Calls `onGranted` once the user opts in
 * (so the caller can swap in the dashboard); shows the calm "not monitoring" state on decline.
 */
export function mountConsentGate(
  root: HTMLElement,
  bridge: ConsentBridge,
  onGranted: () => void,
  declined = false,
): void {
  root.innerHTML = declined ? renderConsentDeclinedMarkup() : renderConsentMarkup();

  const form = root.querySelector<HTMLFormElement>("[data-consent-form]");
  const grantButton = root.querySelector<HTMLButtonElement>("[data-consent-grant]");
  const declineButton = root.querySelector<HTMLButtonElement>("[data-consent-decline]");
  const status = root.querySelector<HTMLElement>("[data-consent-status]");

  const submitGrant = () => {
    void (async () => {
      if (status) {
        status.textContent = "Turning on…";
      }
      try {
        const setupProfile = form ? readSetupProfile(form) : undefined;
        if (form && !setupProfile) {
          if (status) {
            status.textContent = "Add the required setup details first.";
          }
          return;
        }
        const decision = await bridge.grant(setupProfile);
        if (decision.status === "granted") {
          if (status && decision.caregiver_invite?.attempted) {
            status.textContent = decision.caregiver_invite.accepted
              ? "Monitoring is on. Caregiver invite sent."
              : `Monitoring is on, but the caregiver invite failed: ${
                  decision.caregiver_invite.error ?? "check email/API settings"
                }`;
          }
          if (!decision.caregiver_invite || decision.caregiver_invite.accepted) {
            window.setTimeout(onGranted, decision.caregiver_invite ? 900 : 0);
          }
        }
      } catch {
        if (status) {
          status.textContent = "Something went wrong. Please try again.";
        }
      }
    })();
  };

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    submitGrant();
  });
  grantButton?.addEventListener("click", () => {
    if (!form) {
      submitGrant();
    }
  });

  declineButton?.addEventListener("click", () => {
    void (async () => {
      try {
        await bridge.decline();
      } finally {
        mountConsentGate(root, bridge, onGranted, true);
      }
    })();
  });
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function readSetupProfile(form: HTMLFormElement): ConsentSetupProfile | undefined {
  if (!form.reportValidity()) {
    return undefined;
  }

  const data = new FormData(form);
  const displayName = getFormText(data, "displayName");
  const ageRange = data.get("ageRange");
  const monitoringConsent = data.get("monitoringConsent") === "on";
  if (!displayName || !isAgeRange(ageRange) || !monitoringConsent) {
    return undefined;
  }

  const caregiverName = getFormText(data, "caregiverName");
  const caregiverEmail = getFormText(data, "caregiverEmail");
  const caregiverRelationship = getFormText(data, "caregiverRelationship");
  const caregiverSharingConsent = data.get("caregiverSharingConsent") === "on";
  const hasCaregiverFields = Boolean(caregiverName || caregiverEmail || caregiverRelationship);
  const caregiver =
    hasCaregiverFields && caregiverName && caregiverEmail && caregiverSharingConsent
      ? {
          display_name: caregiverName,
          email: caregiverEmail,
          sharing_consent: true,
          ...(caregiverRelationship ? { relationship: caregiverRelationship } : {}),
        }
      : undefined;

  if (hasCaregiverFields && !caregiver) {
    return undefined;
  }

  return {
    display_name: displayName,
    age_range: ageRange,
    ...(caregiver ? { caregiver } : {}),
  };
}

function getFormText(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function isAgeRange(value: FormDataEntryValue | null): value is AgeRange {
  return (
    value === "under_50" ||
    value === "50_59" ||
    value === "60_69" ||
    value === "70_79" ||
    value === "80_plus" ||
    value === "prefer_not_to_say"
  );
}
