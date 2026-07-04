import type { BrowserWindowConstructorOptions } from "electron";

export const desktopMainToolingStatus = "ready" as const;

export const mainWindowOptions = {
  width: 1100,
  height: 720,
  minWidth: 900,
  minHeight: 600,
  title: "Cognitive Fingerprint",
  backgroundColor: "#f6f7f9",
  webPreferences: {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  },
} as const satisfies BrowserWindowConstructorOptions;

export function createMainWindowOptions(preloadPath: string): BrowserWindowConstructorOptions {
  return {
    ...mainWindowOptions,
    webPreferences: {
      ...mainWindowOptions.webPreferences,
      preload: preloadPath,
    },
  };
}

export function getRendererDevServerUrl(env: NodeJS.ProcessEnv): string | undefined {
  return env.ELECTRON_RENDERER_URL;
}
