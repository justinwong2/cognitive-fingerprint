import type { BrowserWindowConstructorOptions } from "electron";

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
