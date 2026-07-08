import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Event, Input, Menu, MenuItemConstructorOptions, Tray } from "electron";

import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveLogoIconPath } from "../src/main/icon";
import { registerAppTray, type TrayManagedWindow } from "../src/main/tray";
import {
  createMainWindowOptions,
  desktopMainToolingStatus,
  getRendererDevServerUrl,
  mainWindowOptions,
  registerFullscreenShortcuts,
} from "../src/main/window";
import {
  desktopRendererToolingStatus,
  getNextTheme,
  getRuntimeStatusText,
} from "../src/renderer/app";

const currentFilePath = fileURLToPath(import.meta.url);
const desktopRoot = path.resolve(path.dirname(currentFilePath), "..");
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.map((tempDir) => rmTempDir(tempDir)));
  tempDirs.length = 0;
});

describe("desktop tooling scaffold", () => {
  it("imports typed desktop entry modules", () => {
    expect(desktopMainToolingStatus).toBe("ready");
    expect(desktopRendererToolingStatus).toBe("ready");
  });

  it("configures an isolated Electron window", () => {
    expect(mainWindowOptions.fullscreen).toBe(false);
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

  it("resolves the source logo while running from the repository", () => {
    const mainOutDirectory = path.join(desktopRoot, "out", "main");

    expect(resolveLogoIconPath(mainOutDirectory)).toBe(
      path.join(desktopRoot, "src", "renderer", "assets", "logo.png"),
    );
  });

  it("falls back to the built renderer logo when source assets are not present", async () => {
    const tempDir = await makeTempDir();
    const mainOutDirectory = path.join(tempDir, "out", "main");
    const rendererAssetsDirectory = path.join(tempDir, "out", "renderer", "assets");
    const builtLogoPath = path.join(rendererAssetsDirectory, "logo-testhash.png");
    await mkdir(mainOutDirectory, { recursive: true });
    await mkdir(rendererAssetsDirectory, { recursive: true });
    await writeFile(builtLogoPath, "logo");

    expect(resolveLogoIconPath(mainOutDirectory)).toBe(builtLogoPath);
  });
});

describe("tray behavior", () => {
  it("leaves minimize to the operating system and hides only on close", () => {
    const window = createFakeWindow();
    const tray = createFakeTray();

    registerAppTray({
      mainWindow: window,
      tray,
      menu: createFakeMenu(),
      quit: vi.fn(),
    });

    const closeEvent = createFakeEvent();
    window.emitFake("close", closeEvent);

    expect(closeEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(window.hide).toHaveBeenCalledTimes(1);
    expect(window.on).not.toHaveBeenCalledWith("minimize", expect.any(Function));
  });

  it("allows quit from the tray menu", () => {
    const quit = vi.fn();
    const window = createFakeWindow();
    const tray = createFakeTray();
    const menu = createFakeMenu();

    const registration = registerAppTray({
      mainWindow: window,
      tray,
      menu,
      quit,
    });
    const quitItem = menu.lastTemplate.find((item) => item.label === "Quit");

    const clickQuit = quitItem?.click as (() => void) | undefined;
    clickQuit?.();

    expect(quit).toHaveBeenCalledTimes(1);
    expect(registration.isQuitting()).toBe(true);

    const closeEvent = createFakeEvent();
    window.emitFake("close", closeEvent);

    expect(closeEvent.preventDefault).not.toHaveBeenCalled();
  });
});

describe("window shortcuts", () => {
  it("exits fullscreen without hiding the window when Escape is pressed", () => {
    const listeners: Array<(event: Event, input: Input) => void> = [];
    const escapeEvent = createFakeEvent();
    const window = {
      hide: vi.fn(),
      isDestroyed: vi.fn(() => false),
      isFullScreen: vi.fn(() => true),
      setFullScreen: vi.fn(),
      webContents: {
        on: vi.fn(
          (eventName: "before-input-event", listener: (event: Event, input: Input) => void) => {
            if (eventName === "before-input-event") {
              listeners.push(listener);
            }
          },
        ),
      },
    };

    registerFullscreenShortcuts(window);
    listeners[0]?.(escapeEvent as Event, createInput("keyDown", "Escape", "Escape"));

    expect(escapeEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(window.setFullScreen).toHaveBeenCalledWith(false);
    expect(window.hide).not.toHaveBeenCalled();
  });

  it("toggles fullscreen when F11 is pressed", () => {
    const listeners: Array<(event: Event, input: Input) => void> = [];
    const f11Event = createFakeEvent();
    const window = {
      hide: vi.fn(),
      isDestroyed: vi.fn(() => false),
      isFullScreen: vi.fn(() => true),
      setFullScreen: vi.fn(),
      webContents: {
        on: vi.fn(
          (eventName: "before-input-event", listener: (event: Event, input: Input) => void) => {
            if (eventName === "before-input-event") {
              listeners.push(listener);
            }
          },
        ),
      },
    };

    registerFullscreenShortcuts(window);
    listeners[0]?.(f11Event as Event, createInput("keyDown", "F11", "F11"));

    expect(f11Event.preventDefault).toHaveBeenCalledTimes(1);
    expect(window.setFullScreen).toHaveBeenCalledWith(false);
    expect(window.hide).not.toHaveBeenCalled();
  });

  it("enters fullscreen when F11 is pressed from a windowed state", () => {
    const listeners: Array<(event: Event, input: Input) => void> = [];
    const f11Event = createFakeEvent();
    const window = {
      hide: vi.fn(),
      isDestroyed: vi.fn(() => false),
      isFullScreen: vi.fn(() => false),
      setFullScreen: vi.fn(),
      webContents: {
        on: vi.fn(
          (eventName: "before-input-event", listener: (event: Event, input: Input) => void) => {
            if (eventName === "before-input-event") {
              listeners.push(listener);
            }
          },
        ),
      },
    };

    registerFullscreenShortcuts(window);
    listeners[0]?.(f11Event as Event, createInput("keyDown", "F11", "F11"));

    expect(f11Event.preventDefault).toHaveBeenCalledTimes(1);
    expect(window.setFullScreen).toHaveBeenCalledWith(true);
    expect(window.hide).not.toHaveBeenCalled();
  });

  it("leaves Escape alone when the window is not fullscreen", () => {
    const listeners: Array<(event: Event, input: Input) => void> = [];
    const escapeEvent = createFakeEvent();
    const window = {
      hide: vi.fn(),
      isDestroyed: vi.fn(() => false),
      isFullScreen: vi.fn(() => false),
      setFullScreen: vi.fn(),
      webContents: {
        on: vi.fn(
          (eventName: "before-input-event", listener: (event: Event, input: Input) => void) => {
            if (eventName === "before-input-event") {
              listeners.push(listener);
            }
          },
        ),
      },
    };

    registerFullscreenShortcuts(window);
    listeners[0]?.(escapeEvent as Event, createInput("keyDown", "Escape", "Escape"));

    expect(escapeEvent.preventDefault).not.toHaveBeenCalled();
    expect(window.setFullScreen).not.toHaveBeenCalled();
    expect(window.hide).not.toHaveBeenCalled();
  });
});

function createInput(type: string, key: string, code: string): Input {
  return {
    alt: false,
    code,
    control: false,
    isAutoRepeat: false,
    isComposing: false,
    key,
    location: 0,
    meta: false,
    modifiers: [],
    shift: false,
    type,
  };
}

async function makeTempDir(): Promise<string> {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "cf-desktop-tooling-"));
  tempDirs.push(tempDir);
  return tempDir;
}

async function rmTempDir(tempDir: string): Promise<void> {
  await rm(tempDir, { recursive: true, force: true });
}

function createFakeEvent(): Pick<Event, "preventDefault"> {
  return { preventDefault: vi.fn() };
}

interface FakeWindow extends TrayManagedWindow {
  emitFake: (event: string, payload: Pick<Event, "preventDefault">) => void;
}

function createFakeWindow(): FakeWindow {
  const listeners = new Map<string, Array<(event: Event) => void>>();
  const window = {
    focus: vi.fn(),
    hide: vi.fn(),
    isDestroyed: vi.fn(() => false),
    isMinimized: vi.fn(() => false),
    on: vi.fn((event: string, listener: (event: Event) => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      return window;
    }),
    restore: vi.fn(),
    show: vi.fn(),
    emitFake(event: string, payload: Pick<Event, "preventDefault">) {
      for (const listener of listeners.get(event) ?? []) {
        listener(payload as Event);
      }
    },
  };

  return window;
}

function createFakeTray(): Tray {
  return {
    on: vi.fn(),
    setContextMenu: vi.fn(),
    setToolTip: vi.fn(),
  } as unknown as Tray;
}

type FakeMenu = typeof Menu & {
  lastTemplate: MenuItemConstructorOptions[];
};

function createFakeMenu(): FakeMenu {
  const fakeMenu = {
    lastTemplate: [] as MenuItemConstructorOptions[],
    buildFromTemplate(template: MenuItemConstructorOptions[]) {
      this.lastTemplate = template;
      return {} as Menu;
    },
  };

  return fakeMenu as unknown as FakeMenu;
}
