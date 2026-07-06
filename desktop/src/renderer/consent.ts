import type { ConsentDecision } from "../main/consentIpc";

/**
 * First-run consent screen, addressed to the monitored person. This is the anti-covert
 * gate: it states, in plain language, what runs, what stays on the device, what leaves,
 * who can see it, and that the person stays in control — before any capture starts.
 */

export interface ConsentBridge {
  getStatus: () => Promise<ConsentDecision>;
  grant: () => Promise<ConsentDecision>;
  decline: () => Promise<ConsentDecision>;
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
        <div class="section-heading">
          <p class="eyebrow">Before we begin</p>
          <h1 id="consent-title">A quiet check-in, only if you want it</h1>
        </div>
        <p class="consent-lead">
          This tool looks for gentle, sustained changes in everyday patterns. It is not a
          diagnosis. Here is exactly how it works before anything turns on:
        </p>
        <ul class="consent-points">
          ${CONSENT_POINTS.map((point) => `<li>${escapeHtml(point)}</li>`).join("")}
        </ul>
        <div class="consent-actions">
          <button class="primary-action" type="button" data-consent-grant>
            Turn on quiet monitoring
          </button>
          <button class="secondary-action" type="button" data-consent-decline>
            Not now
          </button>
        </div>
        <p class="consent-status" data-consent-status></p>
      </section>
    </main>
  `;
}

export function renderConsentDeclinedMarkup(): string {
  return `
    <main class="app-shell">
      <section class="consent-screen" aria-labelledby="consent-declined-title">
        <div class="section-heading">
          <p class="eyebrow">Nothing is being monitored</p>
          <h1 id="consent-declined-title">You're in control</h1>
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

  const grantButton = root.querySelector<HTMLButtonElement>("[data-consent-grant]");
  const declineButton = root.querySelector<HTMLButtonElement>("[data-consent-decline]");
  const status = root.querySelector<HTMLElement>("[data-consent-status]");

  grantButton?.addEventListener("click", () => {
    void (async () => {
      if (status) {
        status.textContent = "Turning on…";
      }
      try {
        const decision = await bridge.grant();
        if (decision.status === "granted") {
          onGranted();
        }
      } catch {
        if (status) {
          status.textContent = "Something went wrong. Please try again.";
        }
      }
    })();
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
