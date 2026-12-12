import { beforeEach, expect, it, vi } from "vitest";
import type { DesktopApi } from "../../src/shared/types";
import type { LibraryDatabase } from "./database";
import type { DownloadManager } from "./downloads/download-manager";
import type { Launcher } from "./launcher";
import type { LibraryManager } from "./library-manager";
import type { SupabaseService } from "./supabase-service";

const bridge = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  api: undefined as DesktopApi | undefined,
  getManualUpdate: vi.fn(), dismissManualUpdate: vi.fn(),
}));
vi.mock("electron", () => ({
  app: { getVersion: () => "1.2.3" },
  BrowserWindow: vi.fn(), dialog: {}, shell: {},
  ipcMain: { handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => bridge.handlers.set(channel, handler) },
  ipcRenderer: {
    invoke: async (channel: string, ...args: unknown[]) => bridge.handlers.get(channel)!({ senderFrame: { url: "https://renderer.example/" } }, ...args),
    on: vi.fn(), removeListener: vi.fn(),
  },
  contextBridge: { exposeInMainWorld: (_name: string, api: DesktopApi) => { bridge.api = api; } },
}));
vi.mock("./updater", () => ({ getManualUpdate: bridge.getManualUpdate, dismissManualUpdate: bridge.dismissManualUpdate }));
import { ipcRenderer } from "electron";
import { registerIpc } from "./ipc";
import "../preload/index";

const downloads = {
  reverifyLocalGames: vi.fn(async () => {}), removeAllMods: vi.fn(async (_gameId: number) => {}),
  startInstalledUpdate: vi.fn(),
  activeGameIds: vi.fn(() => new Set([3])), onUpdate: vi.fn(), removeGameQueueHistory: vi.fn(),
  runExclusive: vi.fn(async (_gameId: number, operation: () => Promise<void>) => operation()),
};
const database = { listLibrary: vi.fn() };
const launcher = { runningIds: vi.fn(() => new Set([4])), launch: vi.fn(async () => {}) };
const library = { deleteGame: vi.fn(async () => {}) };
beforeEach(() => {
  vi.clearAllMocks();
  bridge.handlers.clear();
  registerIpc(() => undefined, database as unknown as LibraryDatabase, downloads as unknown as DownloadManager,
    launcher as unknown as Launcher, library as unknown as LibraryManager, {} as SupabaseService, "https://renderer.example/");
});

it("returns the running app version through trusted preload IPC", async () => {
  expect(await bridge.api!.getAppVersion()).toBe("1.2.3");
  expect(() => bridge.handlers.get("library:get-app-version")!({ senderFrame: { url: "https://untrusted.example/" } })).toThrow(/Untrusted/);
});

it("exposes pending manual updates and dismissal through trusted preload IPC", async () => {
  const notification = { version: "v0.2.0", url: "https://github.com/proton-lgtm/library-box/releases" };
  bridge.getManualUpdate.mockReturnValue(notification);
  expect(await bridge.api!.getManualUpdate()).toEqual(notification);
  await bridge.api!.dismissManualUpdate();
  expect(bridge.dismissManualUpdate).toHaveBeenCalledOnce();
  for (const channel of ["library:get-manual-update", "library:dismiss-manual-update"]) {
    expect(() => bridge.handlers.get(channel)!({ senderFrame: { url: "https://untrusted.example/" } })).toThrow(/Untrusted/);
    expect(() => bridge.handlers.get(channel)!({})).toThrow(/unavailable/);
  }
  expect(bridge.getManualUpdate).toHaveBeenCalledOnce();
  expect(bridge.dismissManualUpdate).toHaveBeenCalledOnce();
});

it("subscribes to manual-update state without exposing Electron events and cleans up", () => {
  const callback = vi.fn();
  const unsubscribe = bridge.api!.onManualUpdate(callback);
  expect(ipcRenderer.on).toHaveBeenCalledWith("library:manual-update", expect.any(Function));
  const listener = vi.mocked(ipcRenderer.on).mock.calls[0][1];
  const notification = { version: "v0.2.0", url: "https://github.com/proton-lgtm/library-box/releases" };
  listener({} as Electron.IpcRendererEvent, notification);
  listener({} as Electron.IpcRendererEvent, null);
  expect(callback.mock.calls).toEqual([[notification], [null]]);
  unsubscribe();
  expect(ipcRenderer.removeListener).toHaveBeenCalledExactlyOnceWith("library:manual-update", listener);
});

it("wires the approved reverify and remove-all-mods preload methods to IPC", async () => {
  await bridge.api!.reverifyLocalGames();
  await bridge.api!.removeAllMods(12);
  expect(downloads.reverifyLocalGames).toHaveBeenCalledOnce();
  expect(downloads.removeAllMods).toHaveBeenCalledWith(12);
});

it("routes versioned updates to the staged update queue", async () => {
  const input = { gameId: 1, url: "https://example.com/game.zip", destination: "existing installation",
    runAfter: false, selectedModIds: [], version: "2.0", operatingSystem: "win" as const, isUpdate: true };
  await bridge.api!.startDownload(input);
  expect(downloads.startInstalledUpdate).toHaveBeenCalledWith(input);
  await expect(bridge.api!.startDownload({ ...input, selectedModIds: [0] })).rejects.toThrow(/cannot apply mods/);
  await expect(bridge.api!.startDownload({ ...input, operatingSystem: "android" as never })).rejects.toThrow();
  expect(downloads.startInstalledUpdate).toHaveBeenCalledTimes(1);
});

it("validates reset IDs and rejects untrusted IPC senders", async () => {
  await expect(bridge.api!.removeAllMods(-1)).rejects.toThrow();
  expect(downloads.removeAllMods).not.toHaveBeenCalled();
  expect(() => bridge.handlers.get("library:reverify-local-games")!({ senderFrame: { url: "https://untrusted.example/" } })).toThrow(/Untrusted/);
  expect(downloads.reverifyLocalGames).not.toHaveBeenCalled();
});

it("protects active library records and serializes launch/delete against resets", async () => {
  await bridge.api!.listLibrary();
  expect(database.listLibrary).toHaveBeenCalledWith(new Set([4]), new Set([3]));
  await bridge.api!.launchGame(12);
  await bridge.api!.deleteGame(12);
  expect(downloads.runExclusive).toHaveBeenCalledTimes(2);
  expect(launcher.launch).toHaveBeenCalledWith(12);
  expect(library.deleteGame).toHaveBeenCalledWith(12);
});
