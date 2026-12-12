import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertUnlinkedPath, extractArchive, findGameRootInArchive, testArchive, type ExtractionProgressListener } from "../archive";
import { findGameLauncher } from "../launcher";
import type { LibraryDatabase } from "../database";

type Record = NonNullable<ReturnType<LibraryDatabase["getDownload"]>>;
interface Journal { id: string; gameId: number; installDir: string; }

function paths(record: Record, id: string) {
  const parent = path.dirname(record.installDir);
  return {
    journal: path.join(parent, `.playmart-update-${record.gameId}.json`),
    stage: path.join(parent, `.playmart-stage-${record.gameId}-${id}`),
    backup: path.join(parent, `.playmart-backup-${record.gameId}-${id}`),
  };
}
function marker(id: string): string { return `playmart-update:${id}`; }
function overlaps(a: string, b: string): boolean {
  const relative = path.relative(a, b);
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`));
}

/** Recover a swap before exposing this installation to launch or local-game verification. */
export async function recoverInstalledUpdate(database: LibraryDatabase, record: Record): Promise<void> {
  const journalPath = paths(record, "").journal;
  await assertUnlinkedPath(journalPath);
  let journal: Journal;
  try { journal = JSON.parse(await readFile(journalPath, "utf8")) as Journal; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      if (record.phaseDetail?.startsWith("playmart-update:")) database.updateDownload(record.gameId, { phaseDetail: null });
      return;
    }
    throw error;
  }
  if (journal.gameId !== record.gameId || journal.installDir !== record.installDir ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(journal.id)) {
    throw new Error("Invalid installed-update recovery journal; no files were changed.");
  }
  const { stage, backup } = paths(record, journal.id);
  await assertUnlinkedPath(record.installDir);
  await assertUnlinkedPath(stage);
  await assertUnlinkedPath(backup);
  if (record.phaseDetail === marker(journal.id)) {
    if (!existsSync(record.installDir) || !existsSync(backup)) {
      throw new Error(`Committed update is incomplete; previous installation may be at ${backup}.`);
    }
    await rm(stage, { recursive: true, force: true });
    // Persist the committed decision before clearing its database marker.
    await rm(journalPath);
    database.updateDownload(record.gameId, { phaseDetail: null });
    return;
  }
  if (existsSync(backup)) {
    if (existsSync(record.installDir)) {
      if (existsSync(stage)) throw new Error(`Update recovery needs manual attention; previous installation is at ${backup}.`);
      await rename(record.installDir, stage);
    }
    try { await rename(backup, record.installDir); }
    catch (error) { throw new Error(`Could not restore the previous installation at ${backup}.`, { cause: error }); }
  }
  if (!existsSync(record.installDir)) throw new Error(`Previous installation is missing; inspect ${backup}.`);
  await rm(stage, { recursive: true, force: true });
  await rm(journalPath);
}

/** Download to an isolated stage, then atomically swap the installation and retain its predecessor. */
export async function installUpdate(
  database: LibraryDatabase,
  record: Record,
  url: string,
  download: (archivePath: string) => Promise<void>,
  checkReady: () => void,
  onProgress: ExtractionProgressListener,
  installedVersion?: string,
): Promise<string> {
  if (!path.isAbsolute(record.installDir) || path.resolve(record.installDir) !== record.installDir ||
      record.installDir === path.parse(record.installDir).root || !overlaps(record.installDir, path.resolve(record.gameRoot))) {
    throw new Error("The recorded installation path is unsafe.");
  }
  for (const id of database.listLocalGameIds()) {
    if (id === record.gameId) continue;
    const other = database.getDownload(id);
    if (other && (overlaps(record.installDir, path.resolve(other.installDir)) || overlaps(path.resolve(other.installDir), record.installDir))) {
      throw new Error("The installation overlaps another local game's folder.");
    }
  }
  await recoverInstalledUpdate(database, record);
  await assertUnlinkedPath(record.installDir);
  const original = await lstat(record.installDir);
  if (!original.isDirectory() || original.isSymbolicLink()) throw new Error("The installation is not a regular directory.");
  const id = randomUUID();
  const { journal, stage, backup } = paths(record, id);
  await assertUnlinkedPath(journal);
  const pendingJournal = `${journal}.${id}.pending`;
  await writeFile(pendingJournal, JSON.stringify({ id, gameId: record.gameId, installDir: record.installDir } satisfies Journal), { flag: "wx" });
  try {
    await rename(pendingJournal, journal);
  } catch (error) {
    await rm(pendingJournal, { force: true });
    throw error;
  }
  try {
    await mkdir(stage);
    const archive = path.join(stage, "game.zip");
    await download(archive);
    await testArchive(archive);
    const root = await findGameRootInArchive(archive, stage);
    await extractArchive(archive, stage, onProgress);
    if (!await findGameLauncher(root)) throw new Error("No compatible game launcher was found in the update archive.");
    checkReady();
    await assertUnlinkedPath(record.installDir);
    const current = await lstat(record.installDir);
    if (original.ino !== current.ino || original.dev !== current.dev) throw new Error("The installation changed while preparing the update.");
    checkReady();
    await rename(record.installDir, backup);
    checkReady();
    await rename(stage, record.installDir);
    checkReady();
    database.saveDownload({
      ...record, url, archivePath: path.join(record.installDir, "game.zip"),
      gameRoot: path.join(record.installDir, path.relative(stage, root)),
      status: "installed", selectedModIds: [], appliedModIds: [], error: null,
      phase: null, phaseDetail: marker(id), extractionProgress: null,
      ...(installedVersion === undefined ? {} : { installedVersion }),
    });
    try {
      await rm(journal);
      database.updateDownload(record.gameId, { phaseDetail: null });
    } catch {
      // The committed marker and journal let startup finish cleanup safely.
    }
    return backup;
  } catch (error) {
    try {
      const current = database.getDownload(record.gameId);
      if (current) await recoverInstalledUpdate(database, current);
    } catch (recoveryError) {
      throw new Error(`Update recovery failed; previous files may be at ${backup}: ${String(recoveryError)}`, { cause: error });
    }
    throw error;
  }
}
