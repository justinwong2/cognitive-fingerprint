import type { Event, Menu, MenuItemConstructorOptions, Tray } from "electron";

export interface AppTrayRegistration {
  readonly isQuitting: () => boolean;
  readonly showWindow: () => void;
}

interface AppTrayDependencies {
  readonly mainWindow: TrayManagedWindow;
  readonly tray: Tray;
  readonly menu: typeof Menu;
  readonly quit: () => void;
}

export interface TrayManagedWindow {
  readonly focus: () => void;
  readonly hide: () => void;
  readonly isDestroyed: () => boolean;
  readonly isMinimized: () => boolean;
  readonly on: (eventName: "close" | "minimize", listener: (event: Event) => void) => void;
  readonly restore: () => void;
  readonly show: () => void;
}

export function registerAppTray({
  mainWindow,
  tray,
  menu,
  quit,
}: AppTrayDependencies): AppTrayRegistration {
  let isQuitting = false;

  const showWindow = (): void => {
    if (mainWindow.isDestroyed()) {
      return;
    }

    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }

    mainWindow.show();
    mainWindow.focus();
  };

  const quitFromTray = (): void => {
    isQuitting = true;
    quit();
  };

  const contextMenuTemplate: MenuItemConstructorOptions[] = [
    { label: "Show Cognitive Fingerprint", click: showWindow },
    { type: "separator" },
    { label: "Quit", click: quitFromTray },
  ];

  tray.setToolTip("Cognitive Fingerprint");
  tray.setContextMenu(menu.buildFromTemplate(contextMenuTemplate));
  tray.on("click", showWindow);

  mainWindow.on("minimize", (event: Event) => {
    event.preventDefault();
    mainWindow.hide();
  });

  mainWindow.on("close", (event: Event) => {
    if (isQuitting) {
      return;
    }

    event.preventDefault();
    mainWindow.hide();
  });

  return {
    isQuitting: () => isQuitting,
    showWindow,
  };
}
