import { describe, expect, it } from "vitest";

import { renderConsentMarkup, renderConsentDeclinedMarkup } from "../src/renderer/consent";

describe("consent screen markup", () => {
  it("states the five plain-language governance points", () => {
    const markup = renderConsentMarkup();

    expect(markup).toContain("runs quietly in the background");
    expect(markup).toContain("stay on this device");
    expect(markup).toContain("anonymous numbers");
    expect(markup).toContain("someone you trust");
    expect(markup).toContain("turn this off at any time");
  });

  it("offers explicit opt-in and opt-out controls", () => {
    const markup = renderConsentMarkup();

    expect(markup).toContain('class="app-shell"');
    expect(markup).toContain("Before we begin, here's exactly how this works.");
    expect(markup).toContain("not a medical test");
    expect(markup).toContain("data-consent-grant");
    expect(markup).toContain("data-consent-decline");
    expect(markup).toContain("Start learning my rhythm");
    expect(markup).toContain("Not now");
  });

  it("collects required local setup fields and optional caregiver details", () => {
    const markup = renderConsentMarkup();

    expect(markup).toContain("Set up this device");
    expect(markup).toContain("Username");
    expect(markup).toContain('name="displayName"');
    expect(markup).toContain("Age range");
    expect(markup).toContain('name="ageRange"');
    expect(markup).toContain("required");
    expect(markup).toContain("Invite a caregiver");
    expect(markup).toContain('name="caregiverName"');
    expect(markup).toContain('name="caregiverRelationship"');
    expect(markup).toContain('name="caregiverEmail"');
    expect(markup).toContain("Leave this blank if you want to add someone later");
    expect(markup).toContain("Email me a short summary every week");
    expect(markup).not.toContain('type="hidden" value="Margaret"');
    expect(markup).not.toContain("Date of birth");
    expect(markup).not.toContain("Medical history");
  });

  it("stays non-diagnostic in its copy", () => {
    const markup = renderConsentMarkup().replace(/\s+/g, " ").toLowerCase();

    expect(markup).toContain("not a diagnosis");
    expect(markup).not.toContain("dementia");
    expect(markup).not.toContain("cognitive decline");
  });

  it("shows a calm, reversible state after declining", () => {
    const markup = renderConsentDeclinedMarkup();

    expect(markup).toContain("Nothing is being monitored");
    expect(markup).toContain("data-consent-grant");
    // No decline button here — the user has already declined and can re-enable.
    expect(markup).not.toContain("data-consent-decline");
  });
});
