// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Game, GameDownloadQueueItem } from "../shared/types";
import { DownloadDialog } from "./DownloadDialog";
import { DownloadsPage } from "./DownloadsPage";
import { GameDetailsPage } from "./GameDetailsPage";

const game: Game = {
  id: 1, name: "Example", thumbnail: "", installDir: null, downloadLinks: { direct: "https://old.example/game.zip" }, mods: [],
  versions: ["2.0", "1.0", "unknown"],
  versionDetails: [
    { version: "2.0", description: "Latest", detailsLastUpdated: null, mods: [], downloadLinks: {
      win: [{ file_ext: "zip", provider_slug: "direct", provider_name: "Direct", download_url: "https://win.example/game.zip" }],
      linux: [
        { file_ext: "tar.gz", provider_slug: "direct", provider_name: "Direct", download_url: "https://linux.example/game.tar.gz" },
        { file_ext: "zip", provider_slug: "mirror", provider_name: "Mirror", download_url: "https://mirror.example/game.zip" },
      ],
    } },
    { version: "1.0", description: "Old", detailsLastUpdated: null, mods: [], downloadLinks: { mac: [{ file_ext: "zip", provider_slug: "direct", provider_name: "Direct", download_url: "https://mac.example/old.zip" }] } },
    { version: "unknown", description: "Unknown", detailsLastUpdated: null, mods: [], downloadLinks: {} },
  ],
};

afterEach(() => { cleanup(); localStorage.clear(); });

describe("version downloads", () => {
  it("switches OS and provider without sending a stale URL", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn().mockResolvedValue(undefined);
    render(<DownloadDialog game={game} destination="C:\\Games" starting={false} onChooseDestination={vi.fn()} onStart={onStart} onClose={vi.fn()} />);
    await user.selectOptions(screen.getByLabelText("Operating system"), "linux");
    await user.click(screen.getByRole("button", { name: /Download source/ }));
    await user.click(screen.getByRole("option", { name: /Mirror/ }));
    await user.click(screen.getByRole("button", { name: "Start download" }));
    expect(onStart).toHaveBeenCalledWith({ url: "https://mirror.example/game.zip", version: "2.0", operatingSystem: "linux", runAfter: false, selectedModIds: [] });
    await user.selectOptions(screen.getByLabelText("Operating system"), "win");
    await user.click(screen.getByRole("button", { name: "Start download" }));
    expect(onStart).toHaveBeenLastCalledWith(expect.objectContaining({ url: "https://win.example/game.zip", operatingSystem: "win" }));
  });

  it("uses the chosen version, and update always targets latest", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn().mockResolvedValue(undefined);
    const props = { game, destination: "C:\\Games", starting: false, selectedVersion: "1.0", onChooseDestination: vi.fn(), onStart, onClose: vi.fn() };
    const { rerender } = render(<DownloadDialog {...props} />);
    await user.click(screen.getByRole("button", { name: "Start download" }));
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ version: "1.0", operatingSystem: "mac", url: "https://mac.example/old.zip" }));
    rerender(<DownloadDialog {...props} isUpdate />);
    expect(screen.queryByRole("button", { name: "Browse" })).toBeNull();
    expect(screen.getByText(/Saves and mods are not automatically merged/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Start update" }));
    expect(onStart).toHaveBeenLastCalledWith(expect.objectContaining({ version: "2.0", isUpdate: true, url: "https://win.example/game.zip" }));
  });

  it("does not fall back to legacy links for a version with no artifacts", () => {
    render(<DownloadDialog game={game} selectedVersion="unknown" destination="C:\\Games" starting={false} onChooseDestination={vi.fn()} onStart={vi.fn()} onClose={vi.fn()} />);
    expect((screen.getByRole("button", { name: "Start download" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("allows an empty unknown version to select its artifacts", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn().mockResolvedValue(undefined);
    const unknownGame = { ...game, versions: [""], versionDetails: [{ ...game.versionDetails![0], version: "" }] };
    render(<DownloadDialog game={unknownGame} selectedVersion="" destination="C:\\Games" starting={false} onChooseDestination={vi.fn()} onStart={onStart} onClose={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Start download" }));
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ version: "", url: "https://win.example/game.zip" }));
  });

  it("offers version selection and a latest-only update without replacing play", async () => {
    const user = userEvent.setup();
    const onSelectVersion = vi.fn();
    const onUpdate = vi.fn();
    const props = { game, selectedVersion: "1.0", onSelectVersion, installed: true, installedVersion: "1.0", onUpdate, downloading: false, onBack: vi.fn(), onDownload: vi.fn(), onViewDownloads: vi.fn(), onLaunch: vi.fn(), onApplyMods: vi.fn(), onOpenExternal: vi.fn(), onReload: vi.fn(), reloading: false };
    const { rerender } = render(<GameDetailsPage {...props} />);
    await user.selectOptions(screen.getByLabelText("Version"), "unknown");
    expect(onSelectVersion).toHaveBeenCalledWith("unknown");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Update to 2.0" }));
    expect(onUpdate).toHaveBeenCalledOnce();
    rerender(<GameDetailsPage {...props} installedVersion="2.0" />);
    expect(screen.queryByRole("button", { name: /Update to/ })).toBeNull();
  });

  it("hides unsupported update queue actions while keeping cancellation", () => {
    const update: GameDownloadQueueItem = { id: "game:1", kind: "game", gameId: 1, gameName: "Example", thumbnail: "", status: "downloading", bytesDownloaded: 0, totalBytes: null, expectedBytes: null, error: null, phase: null, detail: null, phaseDetail: null, installDir: "C:\\Games", isUpdate: true };
    const props = { onPause: vi.fn(), onResume: vi.fn(), onManual: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<DownloadsPage {...props} downloads={[update]} />);
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel Example" })).toBeTruthy();
    rerender(<DownloadsPage {...props} downloads={[{ ...update, status: "failed" }]} />);
    expect(screen.queryByRole("button", { name: "Try Manually" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel Example" })).toBeNull();
    rerender(<DownloadsPage {...props} downloads={[{ ...update, status: "paused" }]} />);
    expect(screen.queryByRole("button", { name: "Resume Example" })).toBeNull();
    rerender(<DownloadsPage {...props} downloads={[{ ...update, isUpdate: false }]} />);
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });

  it("preserves legacy provider downloads", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn().mockResolvedValue(undefined);
    render(<DownloadDialog game={{ ...game, version: "1.0", versions: undefined, versionDetails: undefined }} destination="C:\\Games" starting={false} onChooseDestination={vi.fn()} onStart={onStart} onClose={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Start download" }));
    expect(onStart).toHaveBeenCalledWith({ url: "https://old.example/game.zip", runAfter: false, selectedModIds: [] });
  });
});
