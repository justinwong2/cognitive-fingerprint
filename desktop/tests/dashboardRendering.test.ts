import { describe, expect, it } from "vitest";

import { createCannedDailyFeatureVector } from "../src/sync/dailyFeatureClient";
import { renderDailyFeatureMarkup } from "../src/renderer/app";

describe("daily feature dashboard rendering", () => {
  it("renders stored aggregate numbers for the latest daily vector", () => {
    const vector = createCannedDailyFeatureVector(new Date("2026-07-04T12:00:00.000Z"));

    const markup = renderDailyFeatureMarkup(vector);

    expect(markup).toContain("2026-07-04");
    expect(markup).toContain("Typing rhythm");
    expect(markup).toContain("180");
    expect(markup).toContain("Mouse steadiness");
    expect(markup).toContain("420");
    expect(markup).toContain("Routine shape");
    expect(markup).toContain("96");
    expect(markup).not.toContain("raw_text");
    expect(markup).not.toContain("mouse_coordinates");
    expect(markup).not.toContain("key_sequence");
  });
});
