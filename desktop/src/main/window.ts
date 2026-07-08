import type { BrowserWindowConstructorOptions, Event, Input } from "electron";

export const desktopMainToolingStatus = "ready" as const;

export const mainWindowOptions = {
  width: 1100,
  height: 720,
  minWidth: 900,
  minHeight: 600,
  fullscreen: false,
  title: "Cognitive Fingerprint",
  backgroundColor: "#f6f7f9",
  webPreferences: {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  },
} as const satisfies BrowserWindowConstructorOptions;

export function createMainWindowOptions(
  preloadPath: string,
  iconPath?: string,
): BrowserWindowConstructorOptions {
  return {
    ...mainWindowOptions,
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      ...mainWindowOptions.webPreferences,
      preload: preloadPath,
    },
  };
}

export function getRendererDevServerUrl(env: NodeJS.ProcessEnv): string | undefined {
  return env.ELECTRON_RENDERER_URL;
}

export interface FullscreenShortcutWindow {
  readonly isDestroyed: () => boolean;
  readonly isFullScreen: () => boolean;
  readonly setFullScreen: (fullscreen: boolean) => void;
  readonly webContents: {
    readonly on: (
      eventName: "before-input-event",
      listener: (event: Event, input: Input) => void,
    ) => void;
  };
}

export function registerFullscreenShortcuts(window: FullscreenShortcutWindow): void {
  window.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") {
      return;
    }

    if (window.isDestroyed()) {
      return;
    }

    const isEscape = input.key === "Escape" || input.code === "Escape";
    const isF11 = input.key === "F11" || input.code === "F11";
    if (!isEscape && !isF11) {
      return;
    }

    if (isF11) {
      event.preventDefault();
      window.setFullScreen(!window.isFullScreen());
      return;
    }

    if (window.isFullScreen()) {
      event.preventDefault();
      window.setFullScreen(false);
    }
  });
}
