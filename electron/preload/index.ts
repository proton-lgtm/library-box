import { contextBridge, ipcRenderer } from "electron";
import type { AuthCredentials, DesktopApi, DownloadUpdate, ManualUpdateNotification, StartDownloadInput } from "../../src/shared/types";

const api: DesktopApi = {
  getAppVersion: () => ipcRenderer.invoke("library:get-app-version"),
  getManualUpdate: () => ipcRenderer.invoke("library:get-manual-update"),
  dismissManualUpdate: () => ipcRenderer.invoke("library:dismiss-manual-update"),
  onManualUpdate: (callback: (state: ManualUpdateNotification | null) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: ManualUpdateNotification | null) => callback(state);
    ipcRenderer.on("library:manual-update", listener);
    return () => ipcRenderer.removeListener("library:manual-update", listener);
  },
  listGames: () => ipcRenderer.invoke("library:list-games"),
  refreshCatalog: () => ipcRenderer.invoke("library:refresh-catalog"),
  getAuthState: () => ipcRenderer.invoke("library:get-auth-state"),
  signIn: (credentials: AuthCredentials) => ipcRenderer.invoke("library:sign-in", credentials),
  upgradeAnonymousAccount: (credentials: AuthCredentials) => ipcRenderer.invoke("library:upgrade-account", credentials),
  signOut: () => ipcRenderer.invoke("library:sign-out"),
  openExternal: (url: string) => ipcRenderer.invoke("library:open-external", url),
  listDownloads: () => ipcRenderer.invoke("library:list-downloads"),
  listLibrary: () => ipcRenderer.invoke("library:list-library"),
  reverifyLocalGames: () => ipcRenderer.invoke("library:reverify-local-games"),
  removeAllMods: (gameId: number) => ipcRenderer.invoke("library:remove-all-mods", gameId),
  chooseDestination: () => ipcRenderer.invoke("library:choose-destination"),
  startDownload: (input: StartDownloadInput) => ipcRenderer.invoke("library:start-download", input),
  pauseDownload: (gameId: number) => ipcRenderer.invoke("library:pause-download", gameId),
  resumeDownload: (gameId: number) => ipcRenderer.invoke("library:resume-download", gameId),
  manualDownload: (gameId: number) => ipcRenderer.invoke("library:manual-download", gameId),
  cancelDownload: (gameId: number) => ipcRenderer.invoke("library:cancel-download", gameId),
  dismissTerminalDownload: (gameId: number) => ipcRenderer.invoke("library:dismiss-terminal-download", gameId),
  clearTerminalDownloads: () => ipcRenderer.invoke("library:clear-terminal-downloads"),
  cancelModDownload: (id: string) => ipcRenderer.invoke("library:cancel-mod-download", id),
  retryModDownload: (id: string) => ipcRenderer.invoke("library:retry-mod-download", id),
  applyMods: (gameId: number, modIds: number[]) => ipcRenderer.invoke("library:apply-mods", gameId, modIds),
  launchGame: (gameId: number) => ipcRenderer.invoke("library:launch-game", gameId),
  stopGame: (gameId: number) => ipcRenderer.invoke("library:stop-game", gameId),
  deleteGame: (gameId: number) => ipcRenderer.invoke("library:delete-game", gameId),
  minimizeWindow: () => ipcRenderer.invoke("library:minimize-window"),
  toggleMaximizeWindow: () => ipcRenderer.invoke("library:toggle-maximize-window"),
  isWindowMaximized: () => ipcRenderer.invoke("library:is-window-maximized"),
  closeWindow: () => ipcRenderer.invoke("library:close-window"),
  onDownloadUpdate: (callback: (update: DownloadUpdate) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, update: DownloadUpdate) => callback(update);
    ipcRenderer.on("library:download-update", listener);
    return () => ipcRenderer.removeListener("library:download-update", listener);
  },
  onWindowMaximized: (callback: (maximized: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => callback(maximized);
    ipcRenderer.on("library:window-maximized", listener);
    return () => ipcRenderer.removeListener("library:window-maximized", listener);
  },
};

contextBridge.exposeInMainWorld("library", api);
