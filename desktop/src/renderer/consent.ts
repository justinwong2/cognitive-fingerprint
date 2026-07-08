import type {
  ApplicationResetDecision,
  CaregiverInviteDecision,
  ConsentDecision,
} from "../main/consentIpc";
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
  resetApplication: () => Promise<ApplicationResetDecision>;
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

const CONSENT_STEPS: readonly { label: string; title: string; body: string }[] = [
  {
    label: "01",
    title: "What we notice",
    body: "The rhythm of how you type and move the mouse — never the words you write.",
  },
  {
    label: "02",
    title: "What leaves this device",
    body: "Only anonymous numbers. Anything you type is read here and immediately forgotten.",
  },
  {
    label: "03",
    title: "Who can see it",
    body: "You — and one family member you choose. They see exactly the same view, anytime.",
  },
];

export function renderConsentMarkup(): string {
  return `
    <main class="app-shell">
      <section class="consent-screen" aria-labelledby="consent-title">
        <div class="consent-hero">
          <img class="brand-mark brand-mark-hero" src="${logoUrl}" alt="" />
          <p class="eyebrow">Welcome</p>
          <h1 id="consent-title">Before we begin, here's exactly how this works.</h1>
        </div>
        <p class="consent-lead">
          This app quietly learns the rhythm of how you use your computer, so it can gently
          let you know if something changes. It only starts when you say so.
        </p>
        <form data-consent-form>
          <input name="monitoringConsent" type="hidden" value="on" />

          <div class="consent-setup-panel">
            <p class="consent-panel-title">Set up this device</p>
            <p class="field-help">
              We use this only to personalize your dashboard on this computer.
            </p>
            <div class="consent-setup-grid">
              <label class="field-label">
                <span>Username <span class="field-required">required</span></span>
                <input
                  name="displayName"
                  type="text"
                  maxlength="80"
                  autocomplete="name"
                  placeholder="Margaret"
                  required
                />
              </label>
              <label class="field-label">
                <span>Age range <span class="field-required">required</span></span>
                <select name="ageRange" required>
                  <option value="">Select age range</option>
                  <option value="under_50">Under 50</option>
                  <option value="50_59">50 to 59</option>
                  <option value="60_69">60 to 69</option>
                  <option value="70_79">70 to 79</option>
                  <option value="80_plus">80+</option>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                </select>
              </label>
            </div>
          </div>

          <div class="consent-card-grid" aria-label="Consent summary">
            ${CONSENT_STEPS.map(
              (step) => `
                <article class="consent-card">
                  <span class="consent-card-number">${escapeHtml(step.label)}</span>
                  <h2>${escapeHtml(step.title)}</h2>
                  <p>${escapeHtml(step.body)}</p>
                </article>
              `,
            ).join("")}
          </div>

          <div class="consent-invite-panel">
            <p class="consent-panel-title">
              Invite a caregiver <span class="optional-label">optional, you can do this later</span>
            </p>
            <p class="field-help">
              We'll email them a private link to your dashboard. You can remove their access at any time.
            </p>
            <div class="caregiver-grid">
              <label class="field-label">
                <span>Caregiver name <span class="optional-label">optional</span></span>
                <input
                  name="caregiverName"
                  type="text"
                  maxlength="80"
                  autocomplete="off"
                  placeholder="Sarah"
                />
              </label>
              <label class="field-label">
                <span>Relationship <span class="optional-label">optional</span></span>
                <input
                  name="caregiverRelationship"
                  type="text"
                  maxlength="40"
                  autocomplete="off"
                  placeholder="daughter"
                />
              </label>
              <label class="field-label consent-email-label">
                <span>Caregiver email <span class="optional-label">optional</span></span>
                <input
                  name="caregiverEmail"
                  type="email"
                  maxlength="120"
                  autocomplete="email"
                  placeholder="sarah.tan@gmail.com"
                />
              </label>
            </div>
            <div class="consent-invite-row">
              <span class="field-help">
                Leave this blank if you want to add someone later from Settings.
              </span>
              <button class="invite-action" type="button" data-consent-invite-note>Send invite</button>
            </div>
          </div>

          <label class="checkbox-row consent-digest-row">
            <input name="weeklySummaryConsent" type="checkbox" checked />
            <span>Email me a short summary every week — even when all is well.</span>
          </label>

          <div class="sr-only" aria-label="Consent details">
            <p>This is not a medical test and not a diagnosis.</p>
            <ul class="consent-points">
              ${CONSENT_POINTS.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}
            </ul>
          </div>

          <div class="consent-actions">
            <button class="primary-action" type="submit" data-consent-grant>
              Start learning my rhythm
            </button>
            <button class="secondary-action" type="button" data-consent-decline>
              Not now
            </button>
          </div>
          <p class="consent-footnote">
            Nothing is recorded until you choose Start. You can pause or stop at any time.
          </p>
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
  onGranted: (decision: ConsentDecision) => void,
  declined = false,
): void {
  root.innerHTML = declined ? renderConsentDeclinedMarkup() : renderConsentMarkup();

  const form = root.querySelector<HTMLFormElement>("[data-consent-form]");
  const grantButton = root.querySelector<HTMLButtonElement>("[data-consent-grant]");
  const declineButton = root.querySelector<HTMLButtonElement>("[data-consent-decline]");
  const inviteNoteButton = root.querySelector<HTMLButtonElement>("[data-consent-invite-note]");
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
            status.textContent = "Please fill in your name and age range first.";
          }
          return;
        }
        const decision = await bridge.grant(setupProfile);
        if (decision.status === "granted") {
          if (status && decision.caregiver_invite?.attempted) {
            status.textContent = decision.caregiver_invite.accepted
              ? "Monitoring is on. Caregiver invite sent."
              : "Monitoring is on, but we couldn't send the invitation email. You can try again from your dashboard.";
          }
          if (!decision.caregiver_invite || decision.caregiver_invite.accepted) {
            window.setTimeout(() => onGranted(decision), decision.caregiver_invite ? 900 : 0);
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

  inviteNoteButton?.addEventListener("click", () => {
    if (status) {
      status.textContent = "We'll send the invite after you choose Start.";
    }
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
  const caregiverSharingConsent = Boolean(caregiverEmail);
  const caregiver =
    caregiverEmail && caregiverSharingConsent
      ? {
          display_name: caregiverName || "Family member",
          email: caregiverEmail,
          sharing_consent: true,
          ...(caregiverRelationship ? { relationship: caregiverRelationship } : {}),
        }
      : undefined;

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
