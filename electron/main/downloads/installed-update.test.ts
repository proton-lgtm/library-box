import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { path7za } from "7zip-bin";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Game } from "../../../src/shared/types";
vi.mock("electron", () => ({ BrowserWindow: vi.fn(), session: {} }));
import { LibraryDatabase } from "../database";
import { Launcher } from "../launcher";
import { DownloadManager } from "./download-manager";
import { installUpdate, recoverInstalledUpdate } from "./installed-update";

const dirs: string[] = [];
const databases: LibraryDatabase[] = [];
const launcher = process.platform === "win32" ? "game.exe" : "game.sh";
function latestCatalog(game: Game): Game {
  return {
    ...game,
    versions: ["2", "1"],
    versionDetails: ["2", "1"].map((version) => ({
      version, description: "", detailsLastUpdated: null, mods: [],
      downloadLinks: { win: [{ download_url: `https://example.com/${version === "2" ? "new" : "old"}.zip`, file_ext: "zip", provider_name: "Host", provider_slug: "host", size_bytes: 1234 }] },
    })),
  };
}
function setup() {
  const root = mkdtempSync(path.join(process.cwd(), ".update-test-")); dirs.push(root);
  const installDir = path.join(root, "installed"); const source = path.join(root, "source");
  mkdirSync(installDir); mkdirSync(source);
  writeFileSync(path.join(installDir, launcher), "old");
  writeFileSync(path.join(installDir, "save.dat"), "save");
  writeFileSync(path.join(source, launcher), "new"); chmodSync(path.join(source, launcher), 0o755);
  const archive = path.join(root, "new.zip");
  execFileSync(path7za, ["a", archive, launcher], { cwd: source, stdio: "ignore" });
  const database = new LibraryDatabase(":memory:"); databases.push(database);
  database.seed(JSON.stringify([{ name: "Game", download_links: {}, mods: [] }]));
  database.saveDownload({ gameId: 1, status: "installed", url: "https://example.com/old.zip", installDir, archivePath: path.join(installDir, "game.zip"), runAfter: false, appliedModIds: [0] });
  const record = database.getDownload(1)!;
  return { root, installDir, archive, database, record };
}
afterEach(() => { vi.restoreAllMocks(); for (const db of databases.splice(0)) db.close(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

describe("installed game updates", () => {
  it("installs the fresh archive and retains the complete previous tree without merging saves", async () => {
    const { archive, database, record, installDir } = setup();
    const save = vi.spyOn(database, "saveDownload");
    const backup = await installUpdate(database, record, "https://example.com/new.zip", async (target) => { writeFileSync(target, readFileSync(archive)); }, () => {}, () => {}, "2");
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ installedVersion: "2", phaseDetail: expect.stringMatching(/^playmart-update:/) }));
    expect(readFileSync(path.join(installDir, launcher), "utf8")).toBe("new");
    expect(existsSync(path.join(installDir, "save.dat"))).toBe(false);
    expect(readFileSync(path.join(backup, "save.dat"), "utf8")).toBe("save");
    expect(database.getDownload(1)).toMatchObject({ status: "installed", installedVersion: "2", appliedModIds: [], selectedModIds: [], url: "https://example.com/new.zip" });
  });
  it("downloads an update instead of reusing the old archive and keeps failures installed", async () => {
    const { archive, database, record, installDir } = setup();
    const game = database.getGame(1)!;
    vi.spyOn(database, "getGame").mockReturnValue(latestCatalog(game));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(readFileSync(archive)));
    writeFileSync(record.archivePath, "old archive must not be reused");
    const manager = new DownloadManager(database, new Launcher(database));
    await manager.updateInstalledGame({ gameId: 1, url: "https://example.com/new.zip", version: "2", operatingSystem: "win" });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(readFileSync(path.join(installDir, launcher), "utf8")).toBe("new");
    fetchMock.mockRejectedValueOnce(new Error("network failure"));
    await expect(manager.updateInstalledGame({ gameId: 1, url: "https://example.com/new.zip", version: "2", operatingSystem: "win" })).rejects.toThrow("network failure");
    expect(database.getDownload(1)?.status).toBe("installed");
    expect(readFileSync(path.join(installDir, launcher), "utf8")).toBe("new");
  });
  it("validates the exact version and operating system artifact", async () => {
    const { database, archive } = setup();
    const game = database.getGame(1)!;
    vi.spyOn(database, "getGame").mockReturnValue(latestCatalog(game));
    const manager = new DownloadManager(database, new Launcher(database));
    await expect(manager.updateInstalledGame({ gameId: 1, url: "https://example.com/new.zip", version: "2", operatingSystem: "linux" })).rejects.toThrow(/selected version/);
    await expect(manager.updateInstalledGame({ gameId: 1, url: "https://example.com/other.zip", version: "2", operatingSystem: "win" })).rejects.toThrow(/selected version/);
    await expect(manager.updateInstalledGame({ gameId: 1, url: "https://example.com/new.zip" })).rejects.toThrow(/latest available version/);
    await expect(manager.start({ gameId: 1, url: "https://example.com/new.zip", version: "2", operatingSystem: "linux", destination: process.cwd(), runAfter: false, selectedModIds: [] })).rejects.toThrow(/selected version/);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(readFileSync(archive)));
    const updates: number[] = [];
    manager.onUpdate((item) => { if (item.kind === "game" && item.expectedBytes != null) updates.push(item.expectedBytes); });
    await manager.updateInstalledGame({ gameId: 1, url: "https://example.com/new.zip", version: "2", operatingSystem: "win" });
    expect(updates).toContain(1234);
  });
  it("rejects an older release even when its artifact is valid", async () => {
    const { database, installDir } = setup();
    vi.spyOn(database, "getGame").mockReturnValue(latestCatalog(database.getGame(1)!));
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const manager = new DownloadManager(database, new Launcher(database));
    await expect(manager.updateInstalledGame({ gameId: 1, url: "https://example.com/old.zip", version: "1", operatingSystem: "win" })).rejects.toThrow(/latest available version/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(database.getDownload(1)?.status).toBe("installed");
    expect(readFileSync(path.join(installDir, launcher), "utf8")).toBe("old");
  });
  it("uses the selected release's mods and records its version for a fresh installation", async () => {
    const { root, database, archive } = setup();
    database.removeInactiveDownload(1);
    const game = database.getGame(1)!;
    const oldMod = { name: "Selected mod", download_links: { direct: "https://example.com/selected-mod.zip" }, steps_to_apply: [] };
    const newMod = { name: "Latest mod", download_links: { direct: "https://example.com/latest-mod.zip" }, steps_to_apply: [] };
    vi.spyOn(database, "getGame").mockReturnValue({ ...game, mods: [newMod], versionDetails: [{
      version: "old", description: "", detailsLastUpdated: null, mods: [oldMod],
      downloadLinks: { win: [{ download_url: "https://example.com/old.zip", file_ext: "zip", provider_name: "Host", provider_slug: "host" }] },
    }] });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => String(url).includes("selected-mod")
      ? new Response(null, { status: 500 }) : new Response(readFileSync(archive)));
    const manager = new DownloadManager(database, new Launcher(database));
    await manager.start({ gameId: 1, url: "https://example.com/old.zip", version: "old", operatingSystem: "win", destination: root, runAfter: false, selectedModIds: [0] });
    await vi.waitFor(() => expect(manager.isActive(1)).toBe(false), { timeout: 10000 });
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("selected-mod"))).toBe(true);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("latest-mod"))).toBe(false);
    expect(database.getDownload(1)).toMatchObject({ status: "installed", installedVersion: "old" });
  });
  it("queues an update immediately while reporting invalid selections synchronously", async () => {
    const { database, installDir } = setup();
    const game = database.getGame(1)!;
    vi.spyOn(database, "getGame").mockReturnValue(latestCatalog(game));
    let notifyStarted!: () => void;
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      notifyStarted(); options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    const manager = new DownloadManager(database, new Launcher(database));
    expect(() => manager.startInstalledUpdate({ gameId: 1, url: "https://example.com/bad.zip", version: "2", operatingSystem: "win" })).toThrow(/not listed/);
    manager.startInstalledUpdate({ gameId: 1, url: "https://example.com/new.zip", version: "2", operatingSystem: "win" });
    expect(manager.isActive(1)).toBe(true);
    await started;
    await manager.cancel(1);
    expect(readFileSync(path.join(installDir, launcher), "utf8")).toBe("old");
  });
  it("cancels an in-flight update without changing the installed game", async () => {
    const { database, installDir } = setup();
    const game = database.getGame(1)!;
    vi.spyOn(database, "getGame").mockReturnValue(latestCatalog(game));
    let notifyStarted!: () => void;
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, options) => new Promise((_resolve, reject) => {
      notifyStarted();
      options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    const manager = new DownloadManager(database, new Launcher(database));
    const operation = manager.updateInstalledGame({ gameId: 1, url: "https://example.com/new.zip", version: "2", operatingSystem: "win" });
    const rejected = expect(operation).rejects.toThrow("aborted");
    await started;
    await manager.cancel(1);
    await rejected;
    expect(database.getDownload(1)?.status).toBe("installed");
    expect(readFileSync(path.join(installDir, launcher), "utf8")).toBe("old");
  });
  it("preserves the installation and database if download or commit fails", async () => {
    const { archive, database, record, installDir, root } = setup();
    await expect(installUpdate(database, record, "https://example.com/new.zip", async () => { throw new Error("network"); }, () => {}, () => {})).rejects.toThrow("network");
    const save = vi.spyOn(database, "saveDownload").mockImplementationOnce(() => { throw new Error("commit"); });
    await expect(installUpdate(database, record, "https://example.com/new.zip", async (target) => { writeFileSync(target, readFileSync(archive)); }, () => {}, () => {})).rejects.toThrow("commit");
    save.mockRestore();
    expect(readFileSync(path.join(installDir, launcher), "utf8")).toBe("old");
    expect(readFileSync(path.join(installDir, "save.dat"), "utf8")).toBe("save");
    expect(database.getDownload(1)).toMatchObject({ status: "installed", appliedModIds: [0], url: record.url });
    expect(readdirSync(root).filter((entry) => entry.startsWith(".playmart-"))).toEqual([]);
  });
  it("rejects an update with no launcher without touching the installation", async () => {
    const { database, record, installDir, root } = setup();
    const source = path.join(root, "without-launcher"); mkdirSync(source);
    writeFileSync(path.join(source, "readme.txt"), "not a game");
    const archive = path.join(root, "invalid-game.zip");
    execFileSync(path7za, ["a", archive, "readme.txt"], { cwd: source, stdio: "ignore" });
    await expect(installUpdate(database, record, "https://example.com/new.zip", async (target) => { writeFileSync(target, readFileSync(archive)); }, () => {}, () => {})).rejects.toThrow(/launcher/);
    expect(database.getDownload(1)?.status).toBe("installed");
    expect(readFileSync(path.join(installDir, launcher), "utf8")).toBe("old");
  });
  it("recovers interrupted swaps and preserves committed backups on restart", async () => {
    const { root, database, record, installDir } = setup();
    const id = "12345678-1234-4123-8123-123456789abc";
    const backup = path.join(root, `.playmart-backup-1-${id}`);
    const journal = path.join(root, ".playmart-update-1.json");
    const { renameSync } = await import("node:fs");
    renameSync(installDir, backup); mkdirSync(installDir); writeFileSync(path.join(installDir, launcher), "new");
    writeFileSync(journal, JSON.stringify({ id, gameId: 1, installDir }));
    await recoverInstalledUpdate(database, record);
    expect(readFileSync(path.join(installDir, launcher), "utf8")).toBe("old");
    expect(existsSync(journal)).toBe(false);
    renameSync(installDir, backup); mkdirSync(installDir); writeFileSync(path.join(installDir, launcher), "new");
    writeFileSync(journal, JSON.stringify({ id, gameId: 1, installDir }));
    database.updateDownload(1, { phaseDetail: `playmart-update:${id}`, appliedModIds: [] });
    await recoverInstalledUpdate(database, database.getDownload(1)!);
    expect(readFileSync(path.join(installDir, launcher), "utf8")).toBe("new");
    expect(readFileSync(path.join(backup, "save.dat"), "utf8")).toBe("save");
    expect(database.getDownload(1)?.phaseDetail).toBeNull();
  });
});
