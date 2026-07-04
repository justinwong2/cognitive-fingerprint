import { describe, expect, it } from "vitest";

import { desktopMainToolingStatus } from "../src/main/index";
import { desktopRendererToolingStatus } from "../src/renderer/index";

describe("desktop tooling scaffold", () => {
  it("imports typed desktop entry modules", () => {
    expect(desktopMainToolingStatus).toBe("ready");
    expect(desktopRendererToolingStatus).toBe("ready");
  });
});
