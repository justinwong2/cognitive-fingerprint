import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  createMainWindowOptions,
  desktopMainToolingStatus,
  getRendererDevServerUrl,
  mainWindowOptions,
} from "../src/main/window";
import {
  desktopRendererToolingStatus,
  getNextTheme,
  getRuntimeStatusText,
} from "../src/renderer/app";

const currentFilePath = fileURLToPath(import.meta.url);
const desktopRoot = path.resolve(path.dirname(currentFilePath), "..");

describe("desktop tooling scaffold", () => {
  it("imports typed desktop entry modules", () => {
    expect(desktopMainToolingStatus).toBe("ready");
    expect(desktopRendererToolingStatus).toBe("ready");
  });

  it("configures an isolated Electron window", () => {
    expect(mainWindowOptions.webPreferences.contextIsolation).toBe(true);
    expect(mainWindowOptions.webPreferences.nodeIntegration).toBe(false);
    expect(mainWindowOptions.webPreferences.sandbox).toBe(true);
  });

  it("adds the preload bridge to runtime window options", () => {
    const options = createMainWindowOptions("C:/app/out/preload/index.cjs");

    expect(options.webPreferences?.preload).toBe("C:/app/out/preload/index.cjs");
    expect(options.webPreferences?.contextIsolation).toBe(true);
  });

  it("uses electron-vite's renderer URL when present", () => {
    expect(getRendererDevServerUrl({ ELECTRON_RENDERER_URL: "http://localhost:5173" })).toBe(
      "http://localhost:5173",
    );
  });

  it("exposes renderer runtime status text", () => {
    expect(getRuntimeStatusText()).toBe("Tracking locally");
  });

  it("toggles between light and dark renderer themes", () => {
    expect(getNextTheme("light")).toBe("dark");
    expect(getNextTheme("dark")).toBe("light");
  });

  it("points Electron at the built main process entry", () => {
    const packageJson = JSON.parse(
      readFileSync(path.join(desktopRoot, "package.json"), "utf8"),
    ) as {
      main?: string;
      scripts?: Record<string, string>;
    };

    expect(packageJson.main).toBe("out/main/index.cjs");
    expect(packageJson.scripts?.dev).toBe("node scripts/electron-vite.mjs dev");
    expect(packageJson.scripts?.build).toBe("node scripts/electron-vite.mjs build");
    expect(packageJson.scripts?.preview).toBe("node scripts/electron-vite.mjs preview");
  });
});
