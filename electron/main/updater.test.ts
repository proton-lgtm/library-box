import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  app: { isPackaged: true, getVersion: vi.fn(() => "0.1.3"), once: vi.fn(), removeListener: vi.fn() },
  showMessageBox: vi.fn(), fetch: vi.fn(), openExternal: vi.fn(),
  checkForUpdates: vi.fn(), quitAndInstall: vi.fn(),
}));
vi.mock("electron", () => ({
  app: mocks.app, dialog: { showMessageBox: mocks.showMessageBox },
  net: { fetch: mocks.fetch }, shell: { openExternal: mocks.openExternal },
}));
vi.mock("electron-updater", async () => {
  const { EventEmitter } = await import("node:events");
  return { autoUpdater: Object.assign(new EventEmitter(), {
    checkForUpdates: mocks.checkForUpdates, quitAndInstall: mocks.quitAndInstall,
    autoDownload: false, autoInstallOnAppQuit: true, allowPrerelease: true, allowDowngrade: true,
  }) };
});
let updater: typeof import("./updater");
let autoUpdater: typeof import("electron-updater")["autoUpdater"];
let events: EventEmitter;
const isNewerStableRelease = (tag: string, current: string) => updater.isNewerStableRelease(tag, current);
const supportsAutomaticUpdates = (platform: string, environment: NodeJS.ProcessEnv) => updater.supportsAutomaticUpdates(platform, environment);
const startAutoUpdates = () => updater.startAutoUpdates();
let stop: (() => void) | undefined;
beforeEach(async () => {
  vi.resetModules();
  updater = await import("./updater");
  ({ autoUpdater } = await import("electron-updater"));
  events = autoUpdater as EventEmitter;
  vi.clearAllMocks();
  vi.useFakeTimers();
  mocks.app.isPackaged = true;
  mocks.showMessageBox.mockResolvedValue({ response: 1 });
  mocks.checkForUpdates.mockResolvedValue(null);
  mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ tag_name: "v0.1.4" }) });
  vi.stubEnv("PORTABLE_EXECUTABLE_DIR", "");
  vi.stubEnv("APPIMAGE", "/opt/Playmart.AppImage");
});
afterEach(() => {
  stop?.();
  stop = undefined;
  (autoUpdater as unknown as EventEmitter).removeAllListeners();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each([
  ["v0.1.4", "0.1.3", true], ["v0.1.3", "0.1.3", false],
  ["v0.1.2", "0.1.3", false], ["v0.2.0", "0.1.99", true],
  ["v0.1.3", "0.1.3-beta.1", true], ["v0.1.4-beta.1", "0.1.3", false],
  ["v0.1.4/evil", "0.1.3", false], ["v01.1.4", "0.1.3", false],
])("compares %s with %s", (tag, installed, expected) => {
  expect(isNewerStableRelease(tag, installed)).toBe(expected);
});
it("distinguishes automatic and manual package types", () => {
  expect(supportsAutomaticUpdates("win32", {})).toBe(true);
  expect(supportsAutomaticUpdates("win32", { PORTABLE_EXECUTABLE_DIR: "portable" })).toBe(false);
  expect(supportsAutomaticUpdates("darwin", {})).toBe(true);
  expect(supportsAutomaticUpdates("linux", { APPIMAGE: "/opt/app" })).toBe(true);
  expect(supportsAutomaticUpdates("linux", {})).toBe(false);
});

describe("automatic updates", () => {
  it("skips development builds", () => {
    mocks.app.isPackaged = false;
    stop = startAutoUpdates();
    expect(mocks.checkForUpdates).not.toHaveBeenCalled();
  });
  it("downloads automatically but never installs on exit or after Later", async () => {
    stop = startAutoUpdates();
    expect(mocks.checkForUpdates).toHaveBeenCalledOnce();
    expect(autoUpdater.autoDownload).toBe(true);
    expect(autoUpdater.autoInstallOnAppQuit).toBe(false);
    expect(autoUpdater.allowPrerelease).toBe(false);
    expect(autoUpdater.allowDowngrade).toBe(false);
    events.emit("update-downloaded", { version: "0.1.4" });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.showMessageBox).toHaveBeenCalledOnce();
    expect(mocks.quitAndInstall).not.toHaveBeenCalled();
  });
  it("installs only after explicit approval", async () => {
    mocks.showMessageBox.mockResolvedValue({ response: 0 });
    stop = startAutoUpdates();
    events.emit("update-downloaded", { version: "0.1.4" });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.quitAndInstall).toHaveBeenCalledOnce();
  });
  it("does not install if shutdown starts while the dialog is open", async () => {
    let resolve: (value: { response: number }) => void = () => {};
    mocks.showMessageBox.mockReturnValue(new Promise((done) => { resolve = done; }));
    stop = startAutoUpdates();
    events.emit("update-downloaded", { version: "0.1.4" });
    stop();
    resolve({ response: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.quitAndInstall).not.toHaveBeenCalled();
  });
  it("retries failed checks without interrupting offline usage", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.checkForUpdates.mockRejectedValue(new Error("offline"));
    stop = startAutoUpdates();
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(mocks.checkForUpdates).toHaveBeenCalledTimes(2);
    expect(mocks.showMessageBox).not.toHaveBeenCalled();
    stop();
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(mocks.checkForUpdates).toHaveBeenCalledTimes(2);
  });
});

describe("manual update notifications", () => {
  beforeEach(() => {
    vi.stubGlobal("process", { ...process, platform: "win32" });
    vi.stubEnv("PORTABLE_EXECUTABLE_DIR", "portable");
  });
  afterEach(() => { vi.unstubAllGlobals(); });
  it("retains a notification for late renderers without opening a native dialog", async () => {
    expect(updater.getManualUpdate()).toBeNull();
    const listener = vi.fn();
    const unsubscribe = updater.onManualUpdate(listener);
    stop = startAutoUpdates();
    await vi.advanceTimersByTimeAsync(0);
    const expected = { version: "v0.1.4", url: updater.RELEASE_PAGE };
    expect(mocks.checkForUpdates).not.toHaveBeenCalled();
    expect(mocks.showMessageBox).not.toHaveBeenCalled();
    expect(mocks.openExternal).not.toHaveBeenCalled();
    expect(updater.getManualUpdate()).toEqual(expected);
    expect(listener).toHaveBeenCalledExactlyOnceWith(expected);
    const snapshot = updater.getManualUpdate()!;
    snapshot.url = "https://untrusted.example/";
    expect(updater.getManualUpdate()).toEqual(expected);
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalledOnce();
    unsubscribe();
    updater.dismissManualUpdate();
    expect(listener).toHaveBeenCalledOnce();
  });
  it("dismisses for the entire process, including newer releases and restarted checks", async () => {
    const listener = vi.fn();
    updater.onManualUpdate(listener);
    stop = startAutoUpdates();
    await vi.advanceTimersByTimeAsync(0);
    updater.dismissManualUpdate();
    expect(updater.getManualUpdate()).toBeNull();
    expect(listener).toHaveBeenLastCalledWith(null);
    mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ tag_name: "v0.2.0" }) });
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    stop();
    stop = startAutoUpdates();
    await vi.advanceTimersByTimeAsync(0);
    expect(updater.getManualUpdate()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(mocks.showMessageBox).not.toHaveBeenCalled();
  });
  it("resets dismissal only when process-scoped module state is recreated", async () => {
    updater.dismissManualUpdate();
    vi.resetModules();
    updater = await import("./updater");
    ({ autoUpdater } = await import("electron-updater"));
    events = autoUpdater as EventEmitter;
    stop = startAutoUpdates();
    await vi.advanceTimersByTimeAsync(0);
    expect(updater.getManualUpdate()).toEqual({ version: "v0.1.4", url: updater.RELEASE_PAGE });
  });
  it("retries failed manual checks without interrupting offline usage", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.fetch.mockRejectedValueOnce(new Error("offline"));
    stop = startAutoUpdates();
    await vi.advanceTimersByTimeAsync(0);
    expect(updater.getManualUpdate()).toBeNull();
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(updater.getManualUpdate()).toEqual({ version: "v0.1.4", url: updater.RELEASE_PAGE });
    expect(mocks.showMessageBox).not.toHaveBeenCalled();
  });
  it("suppresses an in-flight release lookup when dismissed", async () => {
    let resolve: (value: unknown) => void = () => {};
    mocks.fetch.mockReturnValue(new Promise((done) => { resolve = done; }));
    stop = startAutoUpdates();
    updater.dismissManualUpdate();
    resolve({ ok: true, json: async () => ({ tag_name: "v0.1.4" }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(updater.getManualUpdate()).toBeNull();
  });
  it("ignores an in-flight lookup after stopping", async () => {
    let resolve: (value: unknown) => void = () => {};
    mocks.fetch.mockReturnValue(new Promise((done) => { resolve = done; }));
    stop = startAutoUpdates();
    stop();
    resolve({ ok: true, json: async () => ({ tag_name: "v0.1.4" }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(updater.getManualUpdate()).toBeNull();
  });
  it("publishes newer stable releases using only the fixed trusted URL", async () => {
    stop = startAutoUpdates();
    await vi.advanceTimersByTimeAsync(0);
    mocks.fetch.mockResolvedValue({ ok: true, json: async () => ({ tag_name: "v0.2.0", html_url: "https://evil.invalid/" }) });
    await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
    expect(updater.getManualUpdate()).toEqual({ version: "v0.2.0", url: updater.RELEASE_PAGE });
  });
  it("skips development builds", async () => {
    mocks.app.isPackaged = false;
    stop = startAutoUpdates();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(updater.getManualUpdate()).toBeNull();
  });
  it.each([
    { tag_name: "v0.1.2" }, { tag_name: "v0.1.3" }, { tag_name: "https://evil.invalid" },
    { tag_name: "v0.1.4-beta.1" }, { tag_name: "v0.1.4", draft: true },
    { tag_name: "v0.1.4", prerelease: true }, null,
  ])("ignores invalid, old, or non-stable releases: %j", async (release) => {
    mocks.fetch.mockResolvedValue({ ok: true, json: async () => release });
    stop = startAutoUpdates();
    await vi.advanceTimersByTimeAsync(0);
    expect(updater.getManualUpdate()).toBeNull();
    expect(mocks.showMessageBox).not.toHaveBeenCalled();
  });
});
